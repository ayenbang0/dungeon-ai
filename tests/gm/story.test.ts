import { describe, expect, it } from "vitest";
import { MockProvider } from "../../src/ai/mock.js";
import type { CompletionRequest, CompletionResult, GmProvider } from "../../src/ai/types.js";
import { createCharacter } from "../../src/engine/character.js";
import { standardArrayFor } from "../../src/game/party.js";
import { loadGameData, emptyGameData } from "../../src/engine/data.js";
import { createRng } from "../../src/engine/rng.js";
import { runDmCommand } from "../../src/gm/dmCommands.js";
import {
  advanceStory, currentAct, offlineStory, parseStoryJson, planStoryWithGm, storyForPlayer, storyForPrompt, type StoryContext,
} from "../../src/gm/story.js";
import type { GameState, Story } from "../../src/game/state.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const hero = createCharacter(data, {
  id: "h", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});

const landmarks = [
  { name: "Millbrook", kind: "town" as const, domain: "overland" as const, summary: "A river town." },
  { name: "Old Watchtower", kind: "site" as const, domain: "overland" as const, summary: "A ruined tower." },
  { name: "Barrow of Kings", kind: "dungeon" as const, domain: "overland" as const, summary: "A burial mound." },
  { name: "Skyreach", kind: "site" as const, domain: "sky" as const, summary: "A floating tower." },
  { name: "The Spire", kind: "dungeon" as const, domain: "overland" as const, summary: "The main dungeon." },
];
const ctx: StoryContext = { hero, villain: "Mortrik the Pale", mainDungeon: "The Spire", landmarks };

const names = new Set(landmarks.map((l) => l.name));

function checkValid(s: Story, c: StoryContext): void {
  expect(s.acts.length).toBeGreaterThanOrEqual(3);
  expect(s.acts.length).toBeLessThanOrEqual(5);
  const last = s.acts[s.acts.length - 1]!;
  expect(last.where).toBe(c.mainDungeon);
  expect(last.goal).toContain(c.villain);
  for (const a of s.acts) {
    expect(a.done).toBe(false);
    if (a.where) expect(names.has(a.where)).toBe(true);
  }
  expect(s.villain).toBe(c.villain);
  expect(s.source).toBe("tables");
  expect(s.hooks.length).toBeGreaterThan(0);
}

describe("offlineStory", () => {
  // If this fails: a seed yields an unwinnable or dangling plan (acts out of range, last act not at the main dungeon, acts pointing at places that do not exist).
  it("is always valid across seeds, with and without data tables", () => {
    for (let i = 0; i < 60; i++) {
      const s = offlineStory(data, createRng(`s-${i}`), ctx);
      checkValid(s, ctx);
      expect(JSON.stringify(s)).toContain(hero.name);
      checkValid(offlineStory(emptyGameData(), createRng(`e-${i}`), ctx), ctx);
    }
  });

  // If this fails: with no side places the planner invents landmarks or drops below 3 acts.
  it("stays valid when the only places are the town and the main dungeon", () => {
    const small: StoryContext = { ...ctx, landmarks: landmarks.filter((l) => l.name === "Millbrook" || l.name === "The Spire") };
    for (let i = 0; i < 20; i++) {
      const s = offlineStory(data, createRng(`small-${i}`), small);
      expect(s.acts.length).toBeGreaterThanOrEqual(3);
      for (const a of s.acts) if (a.where) expect(["Millbrook", "The Spire"]).toContain(a.where);
    }
  });

  // If this fails: replays of one seed diverge (the plan is no longer a pure function of the rng).
  it("is deterministic per seed", () => {
    expect(offlineStory(data, createRng("x"), ctx)).toEqual(offlineStory(data, createRng("x"), ctx));
  });

  // If this fails: a campaign run ignores its book (premise, chapters, villain) and gets a generic plan.
  it("builds from the campaign's premise and chapters", () => {
    const camp = data.campaigns.list().find((c) => c.chapters.some((ch) => ch.locations.length > 0))!;
    const loc = camp.chapters.find((ch) => ch.locations.length > 0)!.locations[0]!.name;
    const c: StoryContext = {
      ...ctx,
      campaign: { id: camp.id, title: camp.title, premise: camp.premise },
      landmarks: [...landmarks, { name: loc, domain: "overland", kind: "site", summary: "x" }],
    };
    const s = offlineStory(data, createRng("camp"), c);
    expect(s.title).toBe(camp.title);
    expect(s.premise.length).toBeGreaterThan(20);
    expect(s.acts.length).toBeGreaterThanOrEqual(3);
    expect(s.acts.length).toBeLessThanOrEqual(5);
    expect(s.acts[s.acts.length - 1]!.where).toBe("The Spire");
  });
});

describe("parseStoryJson", () => {
  const fb = offlineStory(data, createRng("fb"), ctx);

  // If this fails: garbage model output crashes the run start or replaces the plan with junk.
  it("returns the fallback on garbage", () => {
    for (const t of ["", "not json", "{", "[1,2]", "null", "{\"acts\": 4}x", "```json\n```"]) {
      expect(parseStoryJson(t, fb)).toBe(fb);
    }
  });

  // If this fails: a partial reply loses the fields the model did give, or leaves holes (missing acts/hooks).
  it("fills missing fields from the fallback and keeps given ones", () => {
    const s = parseStoryJson("Sure!\n```json\n{\"title\":\"Dust\",\"acts\":\"oops\",\"hooks\":[1,\"A rumour\"]}\n```", fb);
    expect(s.title).toBe("Dust");
    expect(s.premise).toBe(fb.premise);
    expect(s.acts).toEqual(fb.acts);
    expect(s.hooks).toEqual(["A rumour"]);
    expect(s.source).toBe("gm");
  });

  // If this fails: an overlong or overfull reply floods prompts or the UI (acts > 5, giant strings, pre-set done flags).
  it("clamps acts to 5 and strings to their limits and resets done", () => {
    const acts = Array.from({ length: 9 }, (_, i) => ({ name: `A${i}`, goal: "g".repeat(2000), done: true }));
    const s = parseStoryJson(JSON.stringify({ title: "T".repeat(500), acts }), fb);
    expect(s.acts).toHaveLength(5);
    expect(s.acts.every((a) => !a.done && a.goal.length <= 240)).toBe(true);
    expect(s.title.length).toBeLessThanOrEqual(80);
  });

  // If this fails: a reply with fewer than 3 usable acts yields a story that ends too soon.
  it("keeps the fallback acts when fewer than 3 are usable", () => {
    const s = parseStoryJson(JSON.stringify({ acts: [{ name: "a", goal: "b" }, { name: 3 }, "x"] }), fb);
    expect(s.acts).toEqual(fb.acts);
  });
});

describe("rendering and progress", () => {
  const base = (): Story => offlineStory(data, createRng("r"), ctx);
  const gs = { floor: { landmarks: landmarks.map((l) => ({ ...l, pos: { x: 0, y: 0 }, distant: false, discovered: false })) } } as unknown as GameState;

  // If this fails: /story spoils the ending, the stakes, or goals of acts the party has not reached.
  it("storyForPlayer never leaks the ending or future goals", () => {
    const s = base();
    s.acts.forEach((a, i) => { a.goal = `GOAL-${i}`; });
    s.ending = "SECRET-ENDING";
    const t0 = storyForPlayer(s);
    expect(t0).toContain("GOAL-0");
    expect(t0).not.toContain("GOAL-1");
    expect(t0).not.toContain("SECRET-ENDING");
    expect(t0).not.toContain(s.stakes);
    advanceStory(s, 0);
    const t1 = storyForPlayer(s);
    expect(t1).toContain("GOAL-0");
    expect(t1).toContain("GOAL-1");
    expect(t1).not.toContain(`GOAL-${s.acts.length - 1}`.replace(/-\d+$/, "-9"));
    if (s.acts.length > 2) expect(t1).not.toContain(`GOAL-${s.acts.length - 1}`);
    expect(t1).not.toContain("SECRET-ENDING");
  });

  // If this fails: advancing skips or double-counts acts, or finishing leaves a phantom current act.
  it("advanceStory marks acts done in order and currentAct follows", () => {
    const s = base();
    expect(currentAct(s)).toBe(s.acts[0]);
    advanceStory(s, 1);
    expect(s.acts.map((a) => a.done).slice(0, 3)).toEqual([true, true, false]);
    expect(currentAct(s)).toBe(s.acts[2]);
    advanceStory(s, s.acts.length - 1);
    expect(currentAct(s)).toBeUndefined();
    expect(() => advanceStory(s, s.acts.length)).toThrow(RangeError);
    expect(() => advanceStory(s, -1)).toThrow(RangeError);
  });

  // If this fails: the GM prompt lacks the ending/current act, or tells the GM an undiscovered place is known.
  it("storyForPrompt carries ending, current act and discovery state", () => {
    const s = base();
    s.acts[0]!.where = "Old Watchtower";
    const t = storyForPrompt(s, gs);
    expect(t).toContain(s.ending);
    expect(t).toContain(s.acts[0]!.goal);
    expect(t).toContain("NOT yet discovered");
  });

  // If this fails: the /story command is missing or crashes on runs without a plan.
  it("/story answers with the spoiler-safe text, or says there is none", () => {
    const s = base();
    const g = { story: s, party: [hero], floor: gs.floor } as unknown as GameState;
    expect(runDmCommand(data, g, "/story")!.lines.join("\n")).toContain(s.title);
    expect(runDmCommand(data, g, "/story")!.lines.join("\n")).not.toContain(s.ending);
    const none = { party: [hero], floor: gs.floor } as unknown as GameState;
    expect(runDmCommand(data, none, "/story")!.lines[0]).toMatch(/No story/);
  });
});

describe("planStoryWithGm", () => {
  const fb = offlineStory(data, createRng("fb"), ctx);
  const good = JSON.stringify({
    title: "Ash and Iron", premise: "A pale king stirs.", villain: "Somebody Else", stakes: "Ruin.",
    acts: [
      { name: "One", goal: "Ask around.", where: "Millbrook" },
      { name: "Two", goal: "Visit a place.", where: "Nowhere Land" },
      { name: "Three", goal: "End it.", where: "Old Watchtower" },
    ],
    hooks: ["A rumour."], ending: "Peace.",
  });

  // If this fails: a good AI plan is ignored, or it is trusted blindly (unknown places, wrong villain, last act elsewhere).
  it("uses a good reply but conforms it to the world", async () => {
    const p = new MockProvider([{ text: good, toolCalls: [], stopReason: "stop" }]);
    const s = await planStoryWithGm(p, ctx, fb);
    expect(s.source).toBe("gm");
    expect(s.title).toBe("Ash and Iron");
    expect(s.villain).toBe(ctx.villain);
    expect(s.acts[1]!.where).toBeUndefined();
    expect(s.acts[0]!.where).toBe("Millbrook");
    expect(s.acts[2]!.where).toBe("The Spire");
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]!.messages[0]!.content).toContain("The Spire");
  });

  // If this fails: junk from the model (echo text) blocks or alters the offline plan.
  it("returns the fallback on junk", async () => {
    expect(await planStoryWithGm(new MockProvider(), ctx, fb)).toBe(fb);
  });

  // If this fails: a provider error aborts the run start instead of using the offline plan.
  it("returns the fallback when the provider throws", async () => {
    const p: GmProvider = { id: "mock", label: "x", complete: () => Promise.reject(new Error("boom")) };
    expect(await planStoryWithGm(p, ctx, fb)).toBe(fb);
    const q: GmProvider = { id: "mock", label: "x", complete: () => { throw new Error("sync boom"); } };
    expect(await planStoryWithGm(q, ctx, fb)).toBe(fb);
  });

  // If this fails: a hung provider (ignoring the abort signal) freezes the game intro forever.
  it("returns the fallback on timeout even if the provider ignores the signal", async () => {
    const p: GmProvider = { id: "mock", label: "x", complete: (_r: CompletionRequest) => new Promise<CompletionResult>(() => undefined) };
    expect(await planStoryWithGm(p, ctx, fb, { timeoutMs: 20 })).toBe(fb);
  });

  // If this fails: an already-aborted caller still waits for or uses a model reply.
  it("returns the fallback when already aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const p = new MockProvider([{ text: good, toolCalls: [], stopReason: "stop" }]);
    expect(await planStoryWithGm(p, ctx, fb, { signal: ac.signal })).toBe(fb);
    expect(p.calls).toHaveLength(0);
  });
});
