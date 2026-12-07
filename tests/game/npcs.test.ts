import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { generateNpc } from "../../src/engine/npcs.js";
import { createRng } from "../../src/engine/rng.js";
import { posKey } from "../../src/engine/environment.js";
import { runAction } from "../../src/game/actions.js";
import { npcAt, npcCells } from "../../src/game/cells.js";
import { step } from "../../src/game/explore.js";
import { descend } from "../../src/game/travel.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { NPC_ROLES } from "../../src/game/state.js";
import type { GameState, Npc } from "../../src/game/state.js";
import { runDmCommand } from "../../src/gm/dmCommands.js";
import { describeScene } from "../../src/game/scene.js";
import { TERRAIN, terrainAt, type TerrainKind } from "../../src/engine/environment.js";

const data = loadGameData("data");

function options(seed: string, campaignId?: string) {
  const cls = data.classes.require("Fighter");
  return {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], ...(campaignId ? { campaignId } : {}),
  };
}

const peopleOf = (g: GameState): readonly Npc[] => g.floor.npcs ?? [];

/** Puts the party leader on a free cell next to `n` and lights the area so it is in sight. */
function standBeside(g: GameState, n: Npc): void {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const p = { x: n.pos.x + dx, y: n.pos.y + dy };
    const t = TERRAIN[terrainAt(g.floor.layout.env, p) as TerrainKind];
    if (t.passable && !npcAt(g.floor, p)) { g.floor.positions[0] = p; return; }
  }
  throw new Error("no free cell beside the NPC");
}

describe("NPC generation", () => {
  // If this fails: the same seed gives different towns, so saves/replays and tests are not reproducible.
  it("is deterministic per seed", () => {
    const a = peopleOf(newGame(data, options("npc-seed")));
    const b = peopleOf(newGame(data, options("npc-seed")));
    expect(a.length).toBeGreaterThan(0);
    expect(b).toEqual(a);
    expect(peopleOf(newGame(data, options("npc-other")))).not.toEqual(a);
  });

  // If this fails: a role has no way to be generated, so its sprite/behaviour is dead content.
  it("can produce every NpcRole with a complete profile from the book tables", () => {
    for (const role of NPC_ROLES) {
      const n = generateNpc(data, createRng(`role-${role}`), { id: "x", role, pos: { x: 1, y: 1 } });
      expect(n.role).toBe(role);
      for (const k of ["name", "title", "appearance", "talent", "mannerism", "interaction", "ideal", "bond", "flaw"] as const) expect(n[k].length).toBeGreaterThan(0);
      expect(n.met).toBe(false);
    }
  });

  // If this fails: not every role appears in the world (town + overland + dungeons), so some sprites never show.
  it("every non-captive role shows up in some town and captives in some dungeon", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) for (const n of peopleOf(newGame(data, options(`seen-${i}`)))) seen.add(n.role);
    for (const role of ["innkeeper", "smith", "merchant", "guard", "priest", "farmer", "child", "bard", "elder"] as const) expect(seen.has(role)).toBe(true);
    let captives = 0;
    for (let i = 0; i < 12 && captives === 0; i++) {
      const g = newGame(data, options(`cap-${i}`));
      const entrance = g.floor.landmarks?.find((l) => l.dungeon?.main);
      if (!entrance) continue;
      g.floor.positions = g.floor.positions.map(() => ({ ...entrance.pos }));
      expect(descend(data, g)).toBeNull();
      captives += peopleOf(g).filter((n) => n.role === "captive").length;
    }
    expect(captives).toBeGreaterThan(0);
  });
});

describe("NPC placement", () => {
  // If this fails: people spawn inside walls, on the party, on stairs or on each other.
  it("never stands on a blocked, occupied or special cell and the town has at least 8 people", () => {
    for (let i = 0; i < 6; i++) {
      const g = newGame(data, options(`place-${i}`));
      const people = peopleOf(g);
      expect(people.length).toBeGreaterThanOrEqual(8);
      const keys = people.map((n) => posKey(n.pos));
      expect(new Set(keys).size).toBe(keys.length);
      const special = new Set([...g.floor.positions, g.floor.layout.start, g.floor.layout.exit, ...(g.floor.landmarks ?? []).map((l) => l.pos)].map(posKey));
      for (const n of people) {
        const t = TERRAIN[terrainAt(g.floor.layout.env, n.pos) as TerrainKind];
        expect(t.passable && !t.onEnter && !t.opaque, `${n.name} on ${t.label}`).toBe(true);
        expect(special.has(posKey(n.pos)), `${n.name} on a special cell`).toBe(false);
      }
    }
  });

  // If this fails: the campaign book's named NPCs are missing from the world.
  it("puts the campaign chapter's book NPCs in by name", () => {
    const campaign = data.campaigns.list().find((c) => (c.chapters[0]?.npcs.length ?? 0) > 0);
    if (!campaign) throw new Error("no campaign with book NPCs in the data");
    const g = newGame(data, options("book", campaign.id));
    const names = peopleOf(g).filter((n) => n.campaign).map((n) => n.name);
    const book = (campaign.chapters[0]?.npcs ?? []).slice(0, 6).map((n) => n.name);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(book).toContain(n);
  });
});

describe("talking and walking", () => {
  // If this fails: walking onto a person is allowed (they stack with the hero) or the refusal is silent.
  it("refuses to step onto an NPC", () => {
    const g = newGame(data, options("walk"));
    const n = peopleOf(g)[0] as Npc;
    standBeside(g, n);
    const from = g.floor.positions[0] as { x: number; y: number };
    const r = step(data, g, n.pos.x - from.x, n.pos.y - from.y);
    expect(r.moved).toBe(false);
    expect(r.blocked).toContain(n.name);
    expect(g.floor.positions[0]).toEqual(from);
  });

  // If this fails: talk_to_npc forgets the person, or the GM never gets the offer (hook) to roleplay with.
  it("talk_to_npc marks met and returns the hook and profile", () => {
    const g = newGame(data, options("talk"));
    const n = peopleOf(g).find((p) => p.hook) as Npc;
    standBeside(g, n);
    g.floor.explored = "1".repeat(g.floor.explored.length);
    const r = runAction(data, g, "talk_to_npc", { npc: n.name });
    expect(r?.ok).toBe(true);
    expect(r?.text).toContain(n.hook as string);
    expect(r?.text).toContain(n.flaw);
    expect(peopleOf(g).find((p) => p.id === n.id)?.met).toBe(true);
  });

  // If this fails: the player-facing /talk leaks the GM-secret ideal/bond/flaw.
  it("/talk shows the offer but not the secret profile; /npcs lists people in sight", () => {
    const g = newGame(data, options("cmd"));
    const n = peopleOf(g).find((p) => p.hook) as Npc;
    standBeside(g, n);
    const talk = runDmCommand(data, g, `/talk ${n.name}`);
    const text = (talk?.lines ?? []).join("\n");
    expect(text).toContain(n.hook as string);
    expect(text).not.toContain(n.flaw);
    const list = (runDmCommand(data, g, "/npcs")?.lines ?? []).join("\n");
    expect(list).toContain(n.name);
    expect(describeScene(data, g)).toContain(n.name);
  });

  // If this fails: a person out of sight can be talked to by name, leaking the world.
  it("refuses people who are far away", () => {
    const g = newGame(data, options("far"));
    const n = peopleOf(g)[0] as Npc;
    g.floor.positions[0] = { x: 1, y: 1 };
    const r = runAction(data, g, "talk_to_npc", { npc: n.name });
    expect(r?.ok).toBe(false);
  });

  // If this fails: the cell helper misses people and other code places creatures on them.
  it("npcCells covers every person", () => {
    const g = newGame(data, options("cells"));
    expect(npcCells(g.floor).size).toBe(peopleOf(g).length);
  });
});
