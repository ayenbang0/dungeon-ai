/**
 * The game master's voice. One job: turn engine events (a room entered, a fight begun or won, a level gained, a death) and the
 * player's questions into prose. The GM only narrates: every roll and rule has already been resolved by the engine, and the
 * GM's tools can only look things up in the book catalogs and the memory store. With no AI provider (or the mock), or when the
 * provider is slow or fails, an offline narrator writes from the catalogs' own text instead, so play never waits on the network.
 */
import { type ChatMessage, type GmProvider, type ToolCall, type ToolSpec, runToolLoop } from "../ai/index.js";
import type { GameData } from "../engine/data.js";
import { type MemoryRecord, type MemoryStore, newMemoryId, parseMemoryDirectives, renderForPrompt, retrieve } from "../memory/index.js";
import type { GameState } from "../game/state.js";

export type NarrationEvent =
  | { kind: "intro" }
  | { kind: "room"; role: string; roomId: number }
  | { kind: "combat-start"; foes: string[]; surprised?: "party" | "foes"; title?: string }
  | { kind: "victory"; foes: string[]; xpEach: number; loot: string[] }
  | { kind: "level"; name: string; level: number; features: string[] }
  | { kind: "treasure"; items: string[] }
  | { kind: "descend"; depth: number }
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
};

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
    if (!this.provider) return { text: this.offline(e, g), source: "offline" };
    // Rapid events (several rooms in a row) must not pile up requests or CLI processes.
    if (this.inFlight >= this.maxInFlight) return { text: this.offline(e, g), source: "offline" };
    this.inFlight += 1;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
    try {
      const res = await runToolLoop({
        provider: this.provider, system: this.system(g, e), messages: [{ role: "user", content: this.prompt(e, g) } satisfies ChatMessage],
        tools: GM_TOOLS, executeTool: async (call) => this.tool(call, g), maxRounds: 4, maxTokens: 400, signal: ctl.signal,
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
      this.inFlight -= 1;
    }
  }

  private system(g: GameState, e: NarrationEvent): string {
    const memories = this.store ? renderForPrompt(retrieve(this.store, this.prompt(e, g), { limit: 8, runId: g.runId, currentTurn: g.turn }), 1500) : "";
    return [
      "You are the game master narrating a fifth-edition dungeon crawl in a terminal.",
      "You only narrate. The game engine has already resolved every roll, hit, save, damage total and rule; never invent or change numbers, outcomes, monsters, items or spells.",
      "Use the lookup tools to ground descriptions in the books. Write 2-4 vivid sentences in second person, present tense, no lists, no markdown.",
      "To remember a story fact, call note_memory. Never reveal hidden information the party has not seen.",
      g.campaign ? `Campaign backdrop: ${g.campaign.title}. ${g.campaign.premise}` : "",
      `The final enemy is ${g.bossName} on floor ${g.finalDepth}. The party is on floor ${g.depth}.`,
      memories ? `What you remember:\n${memories}` : "",
    ].filter(Boolean).join("\n");
  }

  private prompt(e: NarrationEvent, g: GameState): string {
    const party = g.party.map((c) => `${c.name} (${c.raceName} ${c.className} ${c.level}, ${c.hp.current}/${c.hp.max} HP)`).join("; ");
    const recent = g.messages.slice(-6).map((m) => m.text).join(" | ");
    const what = ((): string => {
      switch (e.kind) {
        case "intro": return "Open the adventure as the party starts its descent.";
        case "room": return `The party enters a ${e.role} room on floor ${g.depth}.`;
        case "combat-start": return `A fight begins against ${e.foes.join(", ")}${e.surprised ? ` (${e.surprised === "party" ? "the party is surprised" : "the enemies are surprised"})` : ""}${e.title ? `; this is the book encounter "${e.title}"` : ""}.`;
        case "victory": return `The party won against ${e.foes.join(", ")}${e.loot.length ? ` and found ${e.loot.join(", ")}` : ""}.`;
        case "level": return `${e.name} reached level ${e.level}${e.features.length ? ` gaining ${e.features.join(", ")}` : ""}.`;
        case "treasure": return `The party found treasure: ${e.items.join(", ") || "coins"}.`;
        case "descend": return `The party descends to floor ${e.depth}.`;
        case "death": return `${e.name} has died: ${e.cause}. Write a short eulogy.`;
        case "won": return `The party has slain ${g.bossName} and conquered the dungeon. Close the tale.`;
        case "ask": return `The player asks you: ${e.question}`;
      }
    })();
    return `${what}\nParty: ${party}\nRecent events: ${recent}`;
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
    const camp = g.campaign ? d.campaigns.find(g.campaign.id) : undefined;
    switch (e.kind) {
      case "intro":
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
      case "death":
        return `${e.name} is gone: ${e.cause}. Their name joins the Legacy Hall.`;
      case "won":
        return `${g.campaign?.villain ?? `The ${g.bossName}`} is dead. ${camp?.endings[0] ? firstSentence(camp.endings[0]) : "The dungeon falls silent."}`;
      case "ask":
        return this.answer(e.question, g);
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
