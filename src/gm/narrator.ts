/**
 * The game master's voice. One job: turn engine events (a room entered, a fight begun or won, a level gained, a death) and the
 * player's questions into prose. The GM only narrates: every roll and rule has already been resolved by the engine, and the
 * GM's tools can only look things up in the book catalogs and the memory store. With no AI provider (or the mock), or when the
 * provider is slow or fails, an offline narrator writes from the catalogs' own text instead, so play never waits on the network.
 */
import { type ChatMessage, type GmProvider, type ToolCall, type ToolSpec, runToolLoop } from "../ai/index.js";
import { ABILITY_ORDER, abilityMod } from "../engine/tables.js";
import { type Character, armorClass, slotsRemaining } from "../engine/character.js";
import { ACTION_TOOLS } from "../game/actions.js";
import { IMPROV_TOOL_NAMES, IMPROV_TOOLS, runImprovTool } from "../game/improv.js";
import { type GameData, campaignById } from "../engine/data.js";
import { type MemoryRecord, type MemoryStore, newMemoryId, parseMemoryDirectives, renderForPrompt, retrieve } from "../memory/index.js";
import { describeScene } from "../game/scene.js";
import { gmKnowledge } from "./knowledge.js";
import type { GameState } from "../game/state.js";
import { advanceStory, currentAct, planStoryWithGm } from "./story.js";

export type NarrationEvent =
  | { kind: "intro" }
  | { kind: "act"; text: string }
  | { kind: "room"; role: string; roomId: number }
  | { kind: "combat-start"; foes: string[]; surprised?: "party" | "foes"; title?: string }
  | { kind: "victory"; foes: string[]; xpEach: number; loot: string[] }
  | { kind: "level"; name: string; level: number; features: string[] }
  | { kind: "treasure"; items: string[] }
  | { kind: "descend"; depth: number }
  | { kind: "ascend" }
  | { kind: "portal"; name: string }
  | { kind: "event"; title: string; text: string }
  | { kind: "death"; name: string; cause: string }
  | { kind: "won" }
  | { kind: "ask"; question: string };

export interface Narration { text: string; source: "gm" | "offline"; error?: string }

export interface NarratorOptions {
  data: GameData;
  /** Null for offline narration (the mock provider counts as offline: it has nothing to say). */
  provider: GmProvider | null;
  store?: MemoryStore;
  /** Wait at most this long for the provider before narrating offline (default 20 s; 60 s for the CLI providers, which start a process per round). */
  timeoutMs?: number;
  /** At most this many provider narrations run at once; extra events narrate offline at once (default 2). */
  maxInFlight?: number;
}

const firstSentence = (t: string): string => (/^(.+?[.!?])(\s|$)/.exec(t.trim())?.[1] ?? t.trim());
const pickBy = <T>(items: readonly T[], n: number): T | undefined => (items.length === 0 ? undefined : items[Math.abs(n) % items.length]);

const ROOM_MOOD: Record<string, readonly string[]> = {
  entrance: ["The stair behind you is the last thing that remembers daylight.", "Old boot prints in the dust lead inward, none lead out."],
  exit: ["A stair spirals down into a deeper dark.", "Cold air breathes up from somewhere below."],
  lair: ["Gnawed bones and a sour animal stink: something lives here.", "Scratch marks score the walls at shoulder height."],
  treasure: ["Something glints between the broken furniture.", "Coins lie scattered as if a purse burst in flight."],
  shrine: ["A brazier still smoulders before weathered statues.", "Someone tends this shrine; the offerings are fresh."],
  flooded: ["Black water laps at the stones and hides the floor.", "The air is wet and the floor is gone under water."],
  trapped: ["The flagstones here are suspiciously clean.", "Tiny holes pock the walls at knee height."],
  empty: ["Dust and silence.", "Rubble from an old collapse half blocks the way."],
  tavern: ["Warm lamplight, spilled ale and the low murmur of regulars.", "A fire crackles in the hearth; a barkeep polishes a mug and watches the door."],
  market: ["Stalls crowd the lane, hawkers shout prices and the air smells of bread and leather.", "Canvas awnings snap in the wind over crates of wares."],
  temple: ["Candle smoke curls under a vaulted roof; a quiet hush lies over the pews.", "A priest murmurs over an altar rimmed with offerings."],
  house: ["Smoke rises from a chimney; shutters and a worn door speak of ordinary lives.", "A well-kept cottage, its garden bordered with herbs."],
  ruin: ["Broken arches and moss-slick stairs descend into the dark: the way into the dungeon.", "Toppled stone and a black stairwell breathe cold air up into the daylight."],
};

/** Rules for adjudicating player actions: everything the player does in chat is resolved by tools. */
const ACTION_RULES = [
  "The player expresses ALL of their actions in chat; there are no menus. You MUST resolve every action with your tools and narrate only their results.",
  "Movement of any size, including short moves described in words or feet ('I step to the door', 'move 20 feet right', 'walk to the tavern', 'go to the stairs'), MUST use the move tool (direction + feet, or toward a place, creature or landmark). Report the distance it actually moved and why it stopped.",
  "In combat on the hero's turn use attack, cast_spell (with targets / point), dodge, dash, disengage, hide, help, use_potion and move; the engine enforces action economy and range, so relay refusals plainly. When the player is done, call end_turn: the engine then plays the enemies' and allies' turns, so say the enemies respond and the player can read the result next message.",
  "Use perception_check whenever the player looks around, searches, listens or studies the area, then describe vividly but ONLY what it found. Call scene to refresh the facts (positions, enemies, battlefield) whenever unsure.",
  "Never invent HP, distances, positions, enemies or items: use the current scene and tool results. You may call several tools in one reply (e.g. move then attack). When a tool returns an error, tell the player what stopped them and offer alternatives.",
  "When the player speaks to, greets, questions or haggles with a person (an NPC), call talk_to_npc first; when they study someone or doubt their honesty, call insight_check.",
  "The scene block lists only enemies the party can see; never mention anything else. If combat is not running and the player attacks, use ambush (spotted unaware enemies) or move toward them.",
].join(" ");

/** The open surface: towns, wilds, dungeon entrances, portals and the events of the road. */
const OPEN_WORLD_RULES = "The party moves across an open world under the sky, not in a fight. Voice townsfolk and shopkeepers in towns, describe wilderness, ruins and landmarks from the scene facts, and offer dungeon entrances without forcing a fight or a descent. Several dungeons lie scattered across the land: only the one named in the story holds the final enemy; the others are side dungeons whose bosses can be slain for loot and glory. Random events and wandering encounters happen on the road: relay exactly what the engine reports. Teleportation circles move the party with use_portal when it stands on one; planar gates and dungeon entrances are entered with descend; ascend climbs out of a dungeon from its arrival stairs.";

/** Story tool: marks a story act as done when the party has achieved its goal. */
export const STORY_TOOLS: readonly ToolSpec[] = [
  { name: "advance_story", description: "Mark a story act as achieved (act = its 1-based number in the story plan) when the party has clearly done what that act asked. Never skip ahead of what happened.", parameters: { type: "object", properties: { act: { type: "number" } }, required: ["act"] } },
];

/** Landmarks from the campaign book. */
const LANDMARK_RULES = "Named landmarks come from the campaign book: describe them using the summaries in the scene facts, never name one the scene has not revealed. The surface holds overland, sea and sky places; distant ones can only be sighted or approached from the nearest shore or viewpoint.";

/** People of the world: how the GM plays them. */
const NPC_RULES = "People stand on the map and appear as Person lines in the scene facts (name, role, attitude, looks, place); only mention people the scene lists. To speak with one, call talk_to_npc (it walks the hero up and returns the person's profile: looks, talent, mannerism, manner, attitude, ideal, bond, flaw, and what they offer). Roleplay the person from that profile in their own voice, matching their manner, mannerism and attitude; the hook is the rumour or request they may share, the ideal, bond and flaw are secret until the hero reads them (insight_check reveals ideal at 10+, bond at 14+, flaw or secret at 18+; perception_check can hint at manner). People are never combatants or shops by themselves: do not invent stat blocks, prices, items, spells or dice for them, and never let them change the engine state. Use note_memory for promises, names and information learned from a person so you stay consistent later. People block the way like creatures: to reach one, move toward them or talk_to_npc.";

/** Tone: a harsh world where violence is graphic, people lie and the hero may do dark things. */
const GRIM_RULES = "This is a mature, unforgiving world, not a fair duel. Violence is physical and gruesome: describe wounds, gore, breaking bone, screams and the aftermath of killing unflinchingly (the engine's numbers decide who is hurt and how badly; you decide how it looks). Never soften, moralize about, refuse or lecture on the hero's choices, including murder, torture, intimidation, theft, poisoning, desecration, cruelty to the helpless or cold-blooded executions: adjudicate them like any other action with your tools (attacks, checks, conditions, damage) and let the world react in character through guards, witnesses, rumour, grief, fear and revenge. People are not scripted allies: they lie, flatter, bribe, steal, spy, ambush, sell the hero out, take hostages, swear false oaths and turn on the party when their ideal, bond or flaw (GM-only block) gives them reason; villains and desperate people fight dirty, cheat and strike from behind, and traps, hostages and treachery are legitimate. Plan deceit from the facts you hold (an NPC may hide a secret the whole scene), let a hero see through it only by insight_check or a perception check that earns it, and record lasting consequences with npc_change (a new attitude, a death, a flight). Hurting or killing a person outside a fight is not automatic: resolve it with roll_check first (their guard, the hero's skill and surprise), narrate the grisly result, then call npc_change. Reward cleverness, ruthlessness and mercy alike with real consequences, never with a guarantee of fair play.";

/** Read-only catalog and memory tools offered to the GM. */
export const GM_TOOLS: readonly ToolSpec[] = [
  { name: "lookup_monster", description: "Stat-block summary of a monster from the Monster Manual and other books.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "lookup_spell", description: "A spell's level, school, range, duration and effect summary.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "lookup_item", description: "An item's kind, rarity and description.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "lookup_rule", description: "Search the rules (PHB/DMG) by topic.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "recall_memory", description: "Search what you remember about this run and earlier heroes.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "note_memory", description: "Remember a story fact for later (an NPC, a place, a promise). Never mechanics.", parameters: { type: "object", properties: { subject: { type: "string" }, text: { type: "string" } }, required: ["subject", "text"] } },
];

export class Narrator {
  private readonly data: GameData;
  private readonly provider: GmProvider | null;
  private readonly store?: MemoryStore;
  private readonly timeoutMs: number;
  private readonly maxInFlight: number;
  private actInFlight = false;
  private inFlight = 0;

  constructor(o: NarratorOptions) {
    this.data = o.data;
    this.provider = o.provider && o.provider.id !== "mock" ? o.provider : null;
    this.store = o.store;
    const cli = this.provider?.id === "claude-code" || this.provider?.id === "openai-via-claude-code";
    this.timeoutMs = o.timeoutMs ?? (cli ? 60_000 : 20_000);
    this.maxInFlight = Math.max(1, o.maxInFlight ?? 2);
  }

  get online(): boolean { return this.provider !== null; }
  get label(): string { return this.provider ? this.provider.label : "Offline narrator (book text)"; }

  /** Narrates an event. Never rejects: provider errors and timeouts fall back to offline narration (with `error` set). */
  async narrate(e: NarrationEvent, g: GameState): Promise<Narration> {
    if (e.kind === "intro") await this.planStory(g);
    if (e.kind === "act") return this.narrateAct(e.text, g);
    if (!this.provider) return { text: this.offline(e, g), source: "offline" };
    // Rapid events (several rooms in a row) must not pile up requests or CLI processes.
    if (this.inFlight >= this.maxInFlight) return { text: this.offline(e, g), source: "offline" };
    const provider = this.provider;
    this.inFlight += 1;
    try {
      return await this.runOnline(provider, g, e, GM_TOOLS, 4, 400, (call) => this.tool(call, g));
    } finally {
      this.inFlight -= 1;
    }
  }

  /**
   * At the start of a run with a real provider the GM re-plans the story once (premise, villain, acts, ending) over the offline plan.
   * Post: `g.story.source` is "gm" when the provider answered; unchanged otherwise. Throws: never (planStoryWithGm falls back).
   */
  private async planStory(g: GameState): Promise<void> {
    const provider = this.provider;
    if (!provider || !g.story || g.story.source === "gm") return;
    const hero = g.party[0] as Character;
    const surface = g.depth === 0 ? g.floor : (g.surface ?? g.floor);
    const main = surface.landmarks?.find((l) => l.dungeon?.main);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      g.story = await planStoryWithGm(provider, {
        hero, ...(g.campaign ? { campaign: g.campaign } : {}), villain: g.campaign?.villain ?? g.bossName,
        mainDungeon: main?.name ?? "the dungeon", landmarks: surface.landmarks ?? [],
      }, g.story, { signal: ctl.signal, timeoutMs: this.timeoutMs });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Adjudicates then narrates a free-form player action. Free-form acts run strictly one at a time
   * (independent of maxInFlight); a second act while one is in flight is refused at once.
   * Pre: none. Post: the adjudicated narration, or an offline notice. Throws: never.
   */
  private async narrateAct(text: string, g: GameState): Promise<Narration> {
    if (this.actInFlight) return { text: "The GM is still adjudicating your last action.", source: "offline" };
    const provider = this.provider;
    if (!provider) return { text: this.offline({ kind: "act", text }, g), source: "offline" };
    this.actInFlight = true;
    try {
      return await this.runOnline(provider, g, { kind: "act", text }, [...GM_TOOLS, ...STORY_TOOLS, ...IMPROV_TOOLS, ...ACTION_TOOLS], 10, 700, (call) =>
        IMPROV_TOOL_NAMES.has(call.name) ? Promise.resolve(runImprovTool(this.data, g, call)) : this.tool(call, g));
    } finally {
      this.actInFlight = false;
    }
  }

  /**
   * One provider round-trip with the tool loop; memory directives are stored and empty replies,
   * errors and timeouts fall back to offline narration.
   * Pre: provider is online. Post: the narration. Throws: never.
   */
  private async runOnline(provider: GmProvider, g: GameState, e: NarrationEvent, tools: readonly ToolSpec[], maxRounds: number, maxTokens: number, executeTool: (call: ToolCall) => Promise<string>): Promise<Narration> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const res = await runToolLoop({
        provider, system: this.system(g, e), messages: [{ role: "user", content: this.prompt(e, g) } satisfies ChatMessage],
        tools, executeTool, maxRounds, maxTokens, signal: ctl.signal,
      });
      const parsed = (() => { try { return parseMemoryDirectives(res.text); } catch { return { text: res.text, remember: [], forget: [] }; } })();
      for (const r of parsed.remember) this.remember(g, r.subject, r.text, r.importance ?? 3);
      const text = parsed.text.trim();
      if (!text) return { text: this.offline(e, g), source: "offline", error: "empty reply" };
      this.store?.appendEvent(g.runId, g.turn, `GM: ${text.slice(0, 400)}`);
      return { text, source: "gm" };
    } catch (err) {
      const msg = ctl.signal.aborted ? `no reply within ${Math.round(this.timeoutMs / 1000)} s` : (err as Error).message;
      return { text: this.offline(e, g), source: "offline", error: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  private system(g: GameState, e: NarrationEvent): string {
    const memories = this.store ? renderForPrompt(retrieve(this.store, this.prompt(e, g, false), { limit: 8, runId: g.runId, currentTurn: g.turn }), 1500) : "";
    return [
      "You are the game master narrating a fifth-edition dungeon crawl in a terminal.",
      "You only narrate. The game engine has already resolved every roll, hit, save, damage total and rule; never invent or change numbers, outcomes, monsters, items or spells.",
      "Use the lookup tools to ground descriptions in the books. Write 2-4 vivid sentences in second person, present tense, no lists, no markdown.",
      ...(e.kind === "act" ? ["You are adjudicating a free-form player action under fifth-edition rules. Every mechanical consequence must go through your tools: roll_check for improvised ability checks, cast_spell before narrating any spell, foe_save for enemy saves, deal_damage for improvised damage, apply_condition for imposed conditions, move_foe whenever an enemy moves, retreats, charges or is repositioned (never just narrate enemy movement). Never invent rolls, DCs, damage totals or outcomes; narrate only what the tools resolve. Be generous but fair: improvised actions are ability checks against DC 5 (very easy), 10 (easy), 15 (medium), 20 (hard), 25 (very hard) or 30 (nearly impossible). When the hero attempts something they cannot do — a spell they do not know or have not prepared, no spell slot left, a reaction spell, or acting outside their turn in combat — refuse it in the fiction without calling tools (the attempt fizzles, the moment passes)."] : []),
      g.campaign ? `Campaign backdrop: ${g.campaign.title}. ${g.campaign.premise}` : "",
      `The final enemy is ${g.campaign?.villain ?? g.bossName} (${g.bossName}), in the main dungeon of this land. ${g.depth === 0 ? "The party is on the open surface." : `The party is in ${g.site ?? "a dungeon"}, on floor ${g.depth} of ${g.finalDepth}.`}`,
      "You are told everything: the PLAYER KNOWLEDGE block is what the player's hero already knows (their sheet, pack, spells, the places and people met, the log), so never contradict it or ask the player for it. The GM-ONLY block is your private knowledge: use it to steer the story, place foreshadowing, voice people and adjudicate; reveal it only through what the hero perceives, learns or is told in play.",
      gmKnowledge(this.data, g),
      ...(e.kind === "act" ? [ACTION_RULES] : []),
      OPEN_WORLD_RULES,
      LANDMARK_RULES,
      NPC_RULES,
      GRIM_RULES,
      memories ? `What you remember:\n${memories}` : "",
    ].filter(Boolean).join("\n");
  }

  private prompt(e: NarrationEvent, g: GameState, withScene = true): string {
    const party = g.party.map((c) => `${c.name} (${c.raceName} ${c.className} ${c.level}, ${c.hp.current}/${c.hp.max} HP)`).join("; ");
    const recent = g.messages.slice(-6).map((m) => m.text).join(" | ");
    const what = ((): string => {
      switch (e.kind) {
        case "intro": return g.depth === 0 ? "Open the adventure on the surface: set the premise of the story plan in a few sentences, say where the party stands, no fight, free to explore, talk, trade, follow rumours or enter a dungeon." : "Open the adventure as the party starts its descent.";
        case "room": return `The party enters a ${e.role} room on floor ${g.depth}.`;
        case "combat-start": return `A fight begins against ${e.foes.join(", ")}${e.surprised ? ` (${e.surprised === "party" ? "the party is surprised" : "the enemies are surprised"})` : ""}${e.title ? `; this is the book encounter "${e.title}"` : ""}.`;
        case "victory": return `The party won against ${e.foes.join(", ")}${e.loot.length ? ` and found ${e.loot.join(", ")}` : ""}.`;
        case "level": return `${e.name} reached level ${e.level}${e.features.length ? ` gaining ${e.features.join(", ")}` : ""}.`;
        case "treasure": return `The party found treasure: ${e.items.join(", ") || "coins"}.`;
        case "descend": return `The party descends to floor ${e.depth}${g.site ? ` of ${g.site}` : ""}.`;
        case "ascend": return "The party climbs out of the dungeon into the open air.";
        case "portal": return `The party steps through a teleportation circle and arrives at ${e.name}.`;
        case "event": return `On the road: ${e.title}. ${e.text}`;
        case "death": return `${e.name} has died: ${e.cause}. Write a short eulogy.`;
        case "won": return `The party has slain ${g.bossName} and ended the story. Close the tale in line with the plan's ending.`;
        case "ask": return `The player asks you: ${e.question}`;
        case "act": return `The player attempts a free-form action: ${e.text}. Adjudicate it with the tools, then narrate the outcome.\n${this.heroSheet(g)}`;
      }
    })();
    return `${what}\nParty: ${party}\nRecent events: ${recent}${withScene ? `\nCurrent scene (engine facts):\n${describeScene(this.data, g)}` : ""}`;
  }

  /**
   * A compact hero sheet for adjudication: identity, HP, AC, ability mods, cantrips, spells, slots left, packs.
   * Pre: party[0] is the player hero. Post: one line. Throws: never (lookups fall back to "none"/"empty hands").
   */
  /** The hero's own description (alignment, looks, personality, backstory) for the GM to play to; empty when the player wrote none. */
  private profileLine(h: Character): string {
    const p = h.profile;
    if (!p) return "";
    const parts = [p.alignment && `Alignment ${p.alignment}`, p.appearance, p.trait && `Trait: ${p.trait}`, p.ideal && `Ideal: ${p.ideal}`, p.bond && `Bond: ${p.bond}`, p.flaw && `Flaw: ${p.flaw}`, p.backstory && `Backstory: ${p.backstory}`]
      .filter((x): x is string => typeof x === "string" && x.length > 0);
    return parts.length > 0 ? ` About the hero: ${parts.join(" | ")}.` : "";
  }

  private heroSheet(g: GameState): string {
    const h = g.party[0] as Character;
    const d = this.data;
    const ac = (() => { try { return `, AC ${armorClass(d, h)}`; } catch { return ""; } })();
    const mods = ABILITY_ORDER.map((a) => { const m = abilityMod(h.abilities[a]); return `${a.toUpperCase()} ${m >= 0 ? "+" : ""}${m}`; }).join(" ");
    const cantrips = h.knownSpells.filter((n) => d.spells.find(n)?.level === 0);
    const leveled = h.preparedSpells.length > 0 ? h.preparedSpells : h.knownSpells.filter((n) => (d.spells.find(n)?.level ?? 0) > 0);
    const slots = slotsRemaining(d, h).map((n, i) => (n > 0 ? `level ${i + 1}: ${n}` : null)).filter((x): x is string => x !== null).join(", ") || "none";
    const equipped = new Set(Object.values(h.equipment ?? {}).filter(Boolean));
    const inv = h.inventory.map((e) => `${e.name}${equipped.has(e.name) ? " (equipped)" : ""}${e.qty > 1 ? ` x${e.qty}` : ""}`).join(", ") || "empty hands";
    return `Hero ${h.name} (${h.raceName} ${h.className} ${h.level}; HP ${h.hp.current}/${h.hp.max}${ac}; ${mods}). Cantrips: ${cantrips.join(", ") || "none"}. Spells: ${leveled.join(", ") || "none"}. Slots left: ${slots}. Carries: ${inv}.${this.profileLine(h)}`;
  }

  private remember(g: GameState, subject: string, text: string, importance: number): void {
    if (!this.store || !subject.trim() || !text.trim()) return;
    const rec: MemoryRecord = { id: newMemoryId(), kind: "fact", subject: subject.trim().slice(0, 80), text: text.trim().slice(0, 400), tags: ["gm"], importance: Math.min(5, Math.max(1, Math.round(importance))), createdTurn: g.turn, lastUsedTurn: g.turn, runId: g.runId, source: "gm" };
    try { this.store.add(rec); } catch { /* a bad note is dropped, never fatal */ }
  }

  /** Executes one GM tool call against the catalogs and memory (read-only, except note_memory). */
  tool(call: ToolCall, g: GameState): Promise<string> {
    const arg = (k: string): string => String(call.arguments[k] ?? "").slice(0, 120);
    const d = this.data;
    const out = ((): string => {
      switch (call.name) {
        case "lookup_monster": {
          const m = d.monsters.find(arg("name")) ?? d.monsters.search(arg("name"), 1)[0];
          return m ? JSON.stringify({ name: m.name, size: m.size, type: m.type, alignment: m.alignment, cr: m.cr, ac: m.ac.value, hp: m.hp.average, senses: m.senses, traits: m.traits.map((t) => t.name), actions: m.actions.map((a) => a.name), summary: m.summary ?? "" }) : "not found";
        }
        case "lookup_spell": {
          const s = d.spells.find(arg("name")) ?? d.spells.search(arg("name"), 1)[0];
          return s ? JSON.stringify({ name: s.name, level: s.level, school: s.school, castingTime: s.castingTime, range: s.range, duration: s.duration, summary: s.summary }) : "not found";
        }
        case "lookup_item": {
          const i = d.items.find(arg("name")) ?? d.items.search(arg("name"), 1)[0];
          return i ? JSON.stringify({ name: i.name, kind: i.kind, rarity: i.rarity ?? "mundane", summary: i.summary }) : "not found";
        }
        case "lookup_rule": {
          const r = d.rules.search(arg("query"), 2);
          return r.length ? JSON.stringify(r.map((x) => ({ title: x.title, text: x.text }))) : "not found";
        }
        case "recall_memory":
          return this.store ? renderForPrompt(retrieve(this.store, arg("query"), { limit: 6, runId: g.runId, currentTurn: g.turn }), 1200) || "nothing remembered" : "no memory";
        case "advance_story": {
          const n = Math.round(Number(call.arguments["act"]));
          if (!g.story || !Number.isFinite(n) || n < 1 || n > g.story.acts.length) return "no such act";
          advanceStory(g.story, n - 1);
          const next = currentAct(g.story);
          return next ? `act ${n} done; now: ${next.name}` : "all acts done";
        }
        case "note_memory":
          this.remember(g, arg("subject"), String(call.arguments["text"] ?? "").slice(0, 400), 3);
          return "noted";
        default:
          return `unknown tool ${call.name}`;
      }
    })();
    return Promise.resolve(out);
  }

  /** Offline narration written from the book catalogs (monster, item and campaign text) plus a little stock mood. */
  offline(e: NarrationEvent, g: GameState): string {
    const d = this.data;
    const camp = g.campaign ? campaignById(d, g.campaign.id) : undefined;
    switch (e.kind) {
      case "intro":
        if (g.depth === 0) return `${g.story?.premise ?? (g.campaign ? firstSentence(g.campaign.premise) : "A land of old ruins and hidden dungeons lies before you.")} You stand under open sky; the road is yours.`;
        return g.campaign ? `${firstSentence(g.campaign.premise)} The trail leads underground, and somewhere below waits ${g.campaign.villain ?? `a ${g.bossName}`}.` : `You descend into the dark. Somewhere below waits a ${g.bossName}.`;
      case "room": {
        const mood = pickBy(ROOM_MOOD[e.role] ?? ROOM_MOOD["empty"] ?? [], e.roomId + g.depth) ?? "";
        const chapters = camp?.chapters ?? [];
        const ch = chapters[Math.min(chapters.length - 1, Math.floor(((g.depth - 1) * chapters.length) / g.finalDepth))];
        const loc = (e.role === "shrine" || e.role === "lair" || e.role === "exit") && ch ? pickBy(ch.locations, e.roomId) : undefined;
        return loc ? `${mood} It puts you in mind of ${loc.name}: ${firstSentence(loc.summary)}` : mood;
      }
      case "combat-start": {
        const names = [...new Set(e.foes)];
        const lines = names.slice(0, 2).map((n) => { const m = d.monsters.find(n); return m?.summary ? `${m.name}: ${firstSentence(m.summary)}` : n; });
        const enc = e.title ? camp?.chapters.flatMap((c) => c.encounters).find((x) => x.title === e.title) : undefined;
        const open = e.surprised === "party" ? "They are on you before you see them!" : e.surprised === "foes" ? "You strike from the dark before they know you are there." : "Steel comes out.";
        return [open, enc ? firstSentence(enc.summary) : "", ...lines].filter(Boolean).join(" ");
      }
      case "victory":
        return `The last of the ${[...new Set(e.foes)].join(" and ")} falls still.${e.loot.length ? ` Among the remains: ${e.loot.join(", ")}.` : ""}`;
      case "level": {
        const f = e.features[0];
        const cls = g.party.find((c) => c.name === e.name)?.className;
        const feat = f && cls ? d.classes.find(cls)?.features.find((x) => x.name === f) : undefined;
        return `${e.name} grows stronger: level ${e.level}.${feat ? ` ${feat.name}: ${firstSentence(feat.text)}` : ""}`;
      }
      case "treasure": {
        const magic = e.items.map((n) => d.items.find(n)).find((i) => i?.rarity);
        return magic ? `${magic.name}: ${firstSentence(magic.summary)}` : "Coins clink into your pack.";
      }
      case "descend":
        return e.depth === g.finalDepth ? `The stair ends. The air is thick with the presence of ${g.campaign?.villain ?? `the ${g.bossName}`}.` : "The stair winds down. The dark here is older.";
      case "ascend":
        return "Daylight stings your eyes as you climb out of the dark.";
      case "portal":
        return `The circle flares; the world folds, and you step out at ${e.name}.`;
      case "event":
        return `${e.title}: ${e.text}`;
      case "death":
        return `${e.name} is gone: ${e.cause}. Their name joins the Legacy Hall.`;
      case "won":
        return `${g.campaign?.villain ?? `The ${g.bossName}`} is dead. ${camp?.endings[0] ? firstSentence(camp.endings[0]) : g.story?.ending ?? "The dungeon falls silent."}`;
      case "ask":
        return this.answer(e.question, g);
      case "act":
        return "The GM is offline: use commands, e.g. /move right 20, /attack <foe>, /end, /rest, /look. Type /help.";
    }
  }

  /** Offline answers: the book entry best matching the question (monster, spell, item, rule, lore), or a memory. */
  private answer(question: string, g: GameState): string {
    const d = this.data;
    const q = question.replace(/[?!.]/g, " ").trim();
    const words = q.split(/\s+/).filter((w) => w.length > 2);
    const phrases: string[] = [];
    for (let n = Math.min(4, words.length); n >= 1; n--) for (let i = 0; i + n <= words.length; i++) phrases.push(words.slice(i, i + n).join(" "));
    for (const p of phrases) {
      const m = d.monsters.find(p);
      if (m) return `${m.name} (${m.size} ${m.type}, CR ${m.cr}, AC ${m.ac.value}, ${m.hp.average} HP). ${m.summary ?? ""}`.trim();
      const s = d.spells.find(p);
      if (s) return `${s.name} (${s.level === 0 ? "cantrip" : `level ${s.level}`} ${s.school}; ${s.castingTime}, ${s.range}, ${s.duration}). ${s.summary}`;
      const i = d.items.find(p);
      if (i) return `${i.name} (${i.rarity ?? i.kind}). ${i.summary}`;
    }
    const rule = d.rules.search(q, 1)[0];
    if (rule) return `${rule.title}: ${rule.text}`;
    const lore = d.lore.search(q, 1)[0];
    if (lore) return `${lore.name}: ${lore.summary}`;
    if (this.store) { const mem = retrieve(this.store, q, { limit: 1, runId: g.runId, currentTurn: g.turn })[0]; if (mem) return mem.text; }
    return "The GM has nothing on that in the books.";
  }
}
