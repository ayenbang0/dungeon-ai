import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { addItem } from "../../src/engine/character.js";
import { gmKnowledge } from "../../src/gm/knowledge.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const fresh = (seed: string) => newGame(data, {
  seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});

const split = (text: string): { player: string; gm: string } => {
  const at = text.indexOf("=== GM-ONLY KNOWLEDGE");
  return { player: text.slice(0, at), gm: text.slice(at) };
};

describe("gmKnowledge", () => {
  // If this fails: the GM is not told what the player's hero carries or knows, so it contradicts the sheet.
  it("lists the hero's pack in the player half", () => {
    const g = fresh("k-pack");
    const hero = g.party[0]!;
    addItem(data, hero, "Rope, Hempen (50 feet)", 1);
    const { player } = split(gmKnowledge(data, g));
    expect(player).toContain("Tess");
    expect(player).toContain("Rope, hempen");
    expect(player).toContain("skills");
  });

  // If this fails: undiscovered places or NPC secrets leak into what the narrator treats as player-known.
  it("keeps undiscovered landmarks and NPC secrets in the GM-only half", () => {
    const g = fresh("k-secret");
    const hidden = (g.floor.landmarks ?? []).find((l) => !l.discovered);
    expect(hidden).toBeDefined();
    const npc = (g.floor.npcs ?? [])[0];
    expect(npc).toBeDefined();
    npc!.met = false;
    const { player, gm } = split(gmKnowledge(data, g));
    expect(gm).toContain(hidden!.name);
    expect(player).not.toContain(`- ${hidden!.name}`);
    expect(gm).toContain(npc!.flaw);
    expect(player).not.toContain(npc!.flaw);
  });

  // If this fails: finding a place does not make it player-known, so the GM keeps hinting at it.
  it("moves a discovered landmark into the player half", () => {
    const g = fresh("k-found");
    const lm = (g.floor.landmarks ?? []).find((l) => !l.discovered)!;
    lm.discovered = true;
    expect(split(gmKnowledge(data, g)).player).toContain(`- ${lm.name}`);
  });
});
