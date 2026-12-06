/**
 * Casino-style dice-roll animation as a pure function of time. One job: given an already-rolled `RollEvent`, say exactly what
 * every die, the running total and the verdict banner look like at animation tick N. The outcome is never decided here:
 * the final faces are the event's real dice; only the tumble in between is cosmetic (and deterministic per seed).
 *
 * Timeline (ticks, default 40 ms each): reels tumble and lock left to right with decelerating face changes (the last faces
 * before a lock are a "near miss" tease at +-1 from the result), the modifier slides in, the total counts up, then the verdict
 * flashes. A d20 with advantage/disadvantage locks both dice, then strikes through the die that does not count.
 */
import type { RollEvent } from "../engine/combat.js";

export const TICK_MS = 40;
/** Most reels drawn at once; more dice than this are rolled as one "pile" reel showing the partial sum. */
export const MAX_REELS = 8;

export interface Reel {
  /** Face shown right now (1..sides) or the pile sum for a pile reel. */
  face: number;
  locked: boolean;
  /** Locked and not counted (the discarded die under advantage/disadvantage). */
  dropped: boolean;
  /** Final value of this reel. */
  final: number;
}

export interface Frame {
  reels: Reel[];
  /** Modifier has been revealed. */
  showModifier: boolean;
  /** Number shown as the total: counts up during the tally and equals `event.total` once done. */
  totalShown: number | null;
  /** Verdict banner text once the tally ends (e.g. "CRITICAL HIT!"), else null. */
  verdict: string | null;
  /** Alternates every few ticks while the verdict flashes, for blinking colour. */
  flash: boolean;
  done: boolean;
}

interface ReelPlan { sides: number; final: number; lockTick: number; dropped: boolean; pile: boolean }

export interface RollPlan {
  event: RollEvent;
  reels: ReelPlan[];
  /** Tick the modifier appears; tally runs for TALLY_TICKS after the last lock. */
  tallyStart: number;
  verdictStart: number;
  totalTicks: number;
}

const FIRST_LOCK = 14;
const LOCK_STAGGER = 6;
const TALLY_TICKS = 8;
const VERDICT_TICKS = 14;
const FLASH_PERIOD = 3;

/** FNV-1a style integer hash for deterministic cosmetic noise. */
function hash(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) { h ^= p | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; }
  return h >>> 0;
}

export function verdictText(ev: RollEvent): string | null {
  switch (ev.outcome) {
    case "crit": return "CRITICAL HIT!";
    case "fumble": return "FUMBLE!";
    case "hit": return "HIT";
    case "miss": return "MISS";
    case "success": return "SUCCESS";
    case "failure": return "FAILURE";
    case "info": return null;
  }
}

/**
 * Builds the timeline for one roll. Pre: `ev.dice` are real rolls in 1..sides when `sides >= 1`. A flat number (`sides === 0`
 * or no dice) gets a plan with no reels: it is revealed after one short tally. Dice beyond MAX_REELS collapse into one pile reel.
 */
export function planRoll(ev: RollEvent): RollPlan {
  const reels: ReelPlan[] = [];
  if (ev.sides >= 1 && ev.dice.length > 0) {
    const keptLeft = [...ev.kept];
    const individual = ev.dice.length <= MAX_REELS;
    if (individual) {
      ev.dice.forEach((d, i) => {
        const k = keptLeft.indexOf(d);
        const kept = k >= 0;
        if (kept) keptLeft.splice(k, 1);
        reels.push({ sides: ev.sides, final: d, lockTick: FIRST_LOCK + i * LOCK_STAGGER, dropped: !kept, pile: false });
      });
    } else {
      const sum = ev.kept.reduce((a, b) => a + b, 0);
      reels.push({ sides: ev.sides * ev.kept.length, final: sum, lockTick: FIRST_LOCK + 2 * LOCK_STAGGER, dropped: false, pile: true });
    }
  }
  const lastLock = reels.reduce((m, r) => Math.max(m, r.lockTick), 0);
  const tallyStart = reels.length === 0 ? 0 : lastLock + 2;
  const verdictStart = tallyStart + TALLY_TICKS;
  const verdict = verdictText(ev) !== null;
  return { event: ev, reels, tallyStart, verdictStart, totalTicks: verdictStart + (verdict ? VERDICT_TICKS : 4) };
}

/** Face of a tumbling reel at `tick`: changes ever more slowly, never repeats, and teases +-1 off the result just before locking. */
function tumbleFace(r: ReelPlan, seed: number, index: number, tick: number): number {
  const remaining = r.lockTick - tick;
  // Change period grows from every tick to every ~5 ticks as the lock approaches.
  const period = remaining > 10 ? 1 : remaining > 6 ? 2 : remaining > 3 ? 3 : 5;
  const slot = Math.floor(tick / period);
  if (remaining <= 5 && r.sides > 2 && !r.pile) {
    const dir = hash(seed, index, 7) % 2 === 0 ? 1 : -1;
    const near = r.final + dir;
    return near < 1 ? r.final + 1 : near > r.sides ? r.final - 1 : near;
  }
  let face = 1 + (hash(seed, index, slot) % r.sides);
  const prev = 1 + (hash(seed, index, slot - 1) % r.sides);
  if (face === prev && r.sides > 1) face = (face % r.sides) + 1;
  return face;
}

/** Frame at `tick` (>= 0). Ticks past the end return the final frame (`done`). `seed` only changes the cosmetic tumble. */
export function frameAt(plan: RollPlan, tick: number, seed = 0): Frame {
  const ev = plan.event;
  const t = Math.max(0, tick);
  const reels: Reel[] = plan.reels.map((r, i) => {
    const locked = t >= r.lockTick;
    return { face: locked ? r.final : tumbleFace(r, seed, i, t), locked, dropped: locked && r.dropped, final: r.final };
  });
  const allLocked = reels.every((r) => r.locked);
  const showModifier = allLocked && t >= plan.tallyStart;
  let totalShown: number | null = null;
  if (allLocked && t >= plan.tallyStart) {
    const p = Math.min(1, (t - plan.tallyStart) / TALLY_TICKS);
    // Ease-out count-up from the bare dice to the total.
    const base = ev.total - ev.modifier;
    const eased = 1 - (1 - p) * (1 - p);
    totalShown = p >= 1 ? ev.total : Math.round(base + (ev.total - base) * eased);
  }
  const verdictOn = t >= plan.verdictStart;
  const verdict = verdictOn ? verdictText(ev) : null;
  return {
    reels, showModifier, totalShown, verdict,
    flash: verdictOn && Math.floor((t - plan.verdictStart) / FLASH_PERIOD) % 2 === 0,
    done: t >= plan.totalTicks,
  };
}

/** Three-line die drawing for one reel; `ascii` uses + - | only. The width is fixed so reels never jitter while digits change. */
export function dieLines(face: number, opts: { ascii: boolean; dropped?: boolean }): [string, string, string] {
  const label = String(face).padStart(3, " ").slice(-3);
  if (opts.ascii) return opts.dropped ? ["+ - +", `:${label}:`, "+ - +"] : ["+---+", `|${label}|`, "+---+"];
  return opts.dropped ? ["┌╌╌╌┐", `┆${label}┆`, "└╌╌╌┘"] : ["╭───╮", `│${label}│`, "╰───╯"];
}
