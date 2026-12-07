/**
 * Starting a run: the player's hero from the creation wizard's choices, two companions whose classes cover what the party lacks,
 * a campaign backdrop from the adventure books, the final boss (the campaign villain when the monster catalog has a fitting stat
 * block) and the first floor. One job: produce a fresh GameState.
 */
import type { Ability } from "../data/schema.js";
import { type GameData, campaignById } from "../engine/data.js";
import { characterSenses } from "../engine/combat.js";
import { createRng } from "../engine/rng.js";
import type { CharacterProfile } from "../engine/character.js";
import type { SpellPicks } from "../engine/loadout.js";
import { chapterFor, markExplored, toggleLight } from "./explore.js";
import { chooseBoss, makeFloor, makeTown } from "./floor.js";
import { buildCompanion, buildHero, complementaryClasses } from "./party.js";
import { type GameState, SAVE_VERSION, say } from "./state.js";

export const FINAL_DEPTH = 5;
/** Expected party level on the last floor, used to size the boss. */
export const FINAL_LEVEL = 4;

export interface NewGameOptions {
  seed: string;
  name: string;
  raceName: string;
  className: string;
  backgroundName: string;
  abilities: Record<Ability, number>;
  classSkills: string[];
  racialChoices?: Ability[];
  /** Fighting Style for a class that adopts one at 1st level (suggested from the gear when omitted). */
  fightingStyle?: string;
  /** Draconic ancestry for a dragonborn (random when omitted). */
  ancestry?: string;
  /** Campaign id from data/campaigns, or "random". Omitted = a free dungeon with no campaign, and the hero starts alone. */
  campaignId?: string;
  /** Companions that join the hero; defaults to 2 in a campaign and 0 otherwise. */
  companions?: number;
  equipmentChoices?: Record<number, number>;
  spellPicks?: SpellPicks;
  languagePicks?: readonly (readonly string[])[];
  profile?: CharacterProfile;
}

export function newGame(data: GameData, o: NewGameOptions): GameState {
  const rng = createRng(o.seed);
  const hero = buildHero(data, rng, {
    id: "pc", name: o.name, raceName: o.raceName, className: o.className, backgroundName: o.backgroundName, abilities: o.abilities,
    classSkills: o.classSkills, racialChoices: o.racialChoices ?? [],
    ...(o.fightingStyle ? { fightingStyle: o.fightingStyle } : {}), ...(o.ancestry ? { ancestry: o.ancestry } : {}),
    ...(o.equipmentChoices ? { equipmentChoices: o.equipmentChoices } : {}), ...(o.spellPicks ? { spellPicks: o.spellPicks } : {}),
    ...(o.languagePicks ? { languagePicks: o.languagePicks } : {}), ...(o.profile ? { profile: o.profile } : {}),
  });
  const campaigns = data.campaigns.list();
  const campaign = o.campaignId === "random" ? (campaigns.length > 0 ? rng.pick(campaigns) : undefined) : o.campaignId ? campaignById(data, o.campaignId) : undefined;
  const party = [hero];
  for (const [i, cls] of complementaryClasses(data, rng, [hero.className], o.companions ?? (campaign ? 2 : 0)).entries()) {
    party.push(buildCompanion(data, rng, `c${i + 1}`, cls, party.map((p) => p.name)));
  }
  const finalDepth: number = FINAL_DEPTH;
  const campaignMonsters = (campaign?.chapters ?? []).flatMap((c) => c.encounters.flatMap((e) => e.monsters.map((m) => m.name)));
  const boss = chooseBoss(data, rng, campaign?.villains ?? [], FINAL_LEVEL, campaignMonsters);
  const g: GameState = {
    version: SAVE_VERSION, runId: `run-${o.seed}-${Date.now().toString(36)}`, seed: o.seed, rngState: 0, turn: 0, seconds: 0, lastLongRest: -1,
    depth: 1, finalDepth,
    ...(campaign ? { campaign: { id: campaign.id, title: campaign.title, premise: campaign.premise, ...(boss.villain ? { villain: boss.villain } : {}) } } : {}),
    bossName: boss.monster.name, bossDefeated: false, party,
    floor: undefined as unknown as GameState["floor"], light: { lit: false, secondsLeft: 0 }, combat: null, combatEncounter: null,
    messages: [], rollQueue: [], combatLogSeen: 0, deeds: [], kills: 0, phase: "explore",
  };
  if (campaign) {
    // A campaign begins in the sunlit surface town; the dungeon entrance is a ruin at its edge.
    g.depth = 0;
    g.floor = makeTown(data, rng, party, campaign.id);
    g.rngState = rng.state;
    say(g, `${campaign.title}. ${campaign.premise}`, "gm");
    say(g, `${boss.villain ? `${boss.villain} (${boss.monster.name})` : `A ${boss.monster.name}`} lairs on floor ${FINAL_DEPTH}. Reach it and end this.`, "warn");
    say(g, `You are ${hero.name}, ${hero.raceName} ${hero.className}.${party.length > 1 ? ` With you: ${party.slice(1).map((c) => `${c.name} the ${c.raceName} ${c.className}`).join(", ")}.` : " You go alone."}`, "info");
    say(g, "You arrive in a surface town under open sky. The dungeon entrance is a stone ruin at the edge of town; talk to the GM to explore, trade or set out.", "info");
  } else {
    const chapter = chapterFor(data, g, 1);
    g.floor = makeFloor(data, rng, party, 1, { final: finalDepth === 1, bossName: g.bossName, campaignEncounters: chapter?.encounters });
    g.rngState = rng.state;
    say(g, `${boss.villain ? `${boss.villain} (${boss.monster.name})` : `A ${boss.monster.name}`} lairs on floor ${FINAL_DEPTH}. Reach it and end this.`, "warn");
    say(g, `You are ${hero.name}, ${hero.raceName} ${hero.className}.${party.length > 1 ? ` With you: ${party.slice(1).map((c) => `${c.name} the ${c.raceName} ${c.className}`).join(", ")}.` : " You go alone."}`, "info");
    say(g, `Floor 1${chapter ? `: ${chapter.title}` : ""}.`, "info");
    if (characterSenses(data, hero).darkvision === 0) toggleLight(data, g);
  }
  markExplored(data, g);
  return g;
}
