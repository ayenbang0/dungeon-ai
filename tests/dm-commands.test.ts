import { describe, expect, it } from "vitest";
import { loadGameData } from "../src/engine/data.js";
import type { GameState } from "../src/game/state.js";
import { newGame } from "../src/game/newgame.js";
import { DM_COMMANDS, runDmCommand } from "../src/gm/dmCommands.js";

const data = loadGameData("data");

const FIGHTER_ABILITIES = { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 };
const WIZARD_ABILITIES = { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 };

function fighterGame(seed = "dm-test"): GameState {
  return newGame(data, {
    seed, name: "Briana", raceName: "Human", className: "Fighter", backgroundName: "Soldier",
    abilities: { ...FIGHTER_ABILITIES }, classSkills: ["Athletics", "Perception"], companions: 0,
  });
}

function wizardGame(seed = "dm-wiz"): GameState {
  return newGame(data, {
    seed, name: "Milo", raceName: "Human", className: "Wizard", backgroundName: "Sage",
    abilities: { ...WIZARD_ABILITIES }, classSkills: ["Arcana", "History"], companions: 0,
  });
}

describe("ask-the-DM commands", () => {
  // If this fails: Fireball lookup lost its school, hero classes or slot line (spell page or catalog broken).
  it("describes /spell Fireball with level, school and hero slots", () => {
    const reply = runDmCommand(data, wizardGame(), "/spell Fireball");
    expect(reply).not.toBeNull();
    const text = reply!.lines.join("\n");
    expect(text).toContain("Fireball");
    expect(text.toLowerCase()).toContain("evocation");
    expect(text).toContain("level 3");
    expect(text).toContain("Wizard");
    expect(text).toContain("slots");
    expect(reply!.lines.every((l) => l.length <= 100)).toBe(true);
  });

  // If this fails: unknown input no longer gets the polite command list (users get silence instead of help).
  it("answers an unknown command by listing the commands", () => {
    const reply = runDmCommand(data, fighterGame(), "/frobnicate");
    expect(reply).not.toBeNull();
    const text = reply!.lines.join("\n");
    expect(text).toContain("Unknown command");
    for (const c of DM_COMMANDS) expect(text).toContain(c.usage);
  });

  // If this fails: plain chat is misrouted into the command interpreter (or commands stop being recognized).
  it("returns null for non-command input", () => {
    expect(runDmCommand(data, fighterGame(), "hello, dm")).toBeNull();
    expect(runDmCommand(data, fighterGame(), "attack the goblin")).toBeNull();
  });

  // If this fails: /me lost the hero's race or class (character summary broken).
  it("/me mentions the hero's race and class", () => {
    const reply = runDmCommand(data, fighterGame(), "/me");
    expect(reply).not.toBeNull();
    const text = reply!.lines.join("\n");
    expect(text).toContain("Human");
    expect(text).toContain("Fighter");
    expect(text).toContain("Briana");
  });

  // If this fails: /inv no longer marks the equipped weapon (equipment display broken).
  it("/inv lists the equipped weapon", () => {
    const g = fighterGame();
    const main = g.party[0]?.equipment.mainHand;
    expect(main).toBeTruthy();
    const text = runDmCommand(data, g, "/inv")!.lines.join("\n");
    expect(text).toContain(main!);
    expect(text).toContain("main hand");
  });

  // If this fails: /roll is no longer deterministic per seed, or giant dice pools are accepted (rng misuse or missing guard).
  it("/roll is deterministic for the same seed and rejects /roll 99d9999", () => {
    const a = runDmCommand(data, fighterGame("same-seed"), "/roll 2d6+3")!.lines;
    const b = runDmCommand(data, fighterGame("same-seed"), "/roll 2d6+3")!.lines;
    expect(a).toEqual(b);
    expect(a.join("\n")).toContain("2d6+3");
    const rejected = runDmCommand(data, fighterGame("same-seed"), "/roll 99d9999")!.lines.join("\n");
    expect(rejected).toContain("20 dice");
  });

  // If this fails: ambiguous names no longer offer suggestions (players get a dead end instead of choices).
  it("an ambiguous name returns suggestions", () => {
    const reply = runDmCommand(data, fighterGame(), "/spell fire");
    expect(reply).not.toBeNull();
    const text = reply!.lines.join("\n");
    expect(text).toContain("Did you mean");
    expect(reply!.lines.length).toBeGreaterThanOrEqual(4);
    expect(reply!.lines.filter((l) => l.startsWith("- Fire")).length).toBeGreaterThanOrEqual(2);
  });

  // If this fails: a Wizard's /spells page lost its slot counts (spellcaster display broken).
  it("/spells for a Wizard shows slots", () => {
    const reply = runDmCommand(data, wizardGame(), "/spells");
    expect(reply).not.toBeNull();
    const text = reply!.lines.join("\n");
    expect(text.toLowerCase()).toContain("slots");
    expect(text).toContain("Level 1");
  });

  // If this fails: some DM page emits a line wider than the terminal contract (100 columns).
  it("every page keeps lines within 100 columns", () => {
    const g = fighterGame();
    const queries = [
      "/help", "/me", "/inventory", "/inv", "/spells", "/skills", "/features",
      "/spell Fireball", "/monster Goblin", "/item Longsword", "/class Wizard",
      "/race Human", "/background Soldier", "/feat Alert", "/rule Ability Checks",
      "/condition Blinded", "/where", "/roll d20",
    ];
    const lore = runDmCommand(data, g, "/lore Aglarond");
    expect(lore).not.toBeNull();
    for (const q of [...queries, "/lore Aglarond"]) {
      const reply = runDmCommand(data, g, q);
      expect(reply, q).not.toBeNull();
      for (const line of reply!.lines) expect(line.length, `${q}: ${line}`).toBeLessThanOrEqual(100);
    }
  });
});
