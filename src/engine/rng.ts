/**
 * Seeded deterministic random numbers.
 *
 * One job: turn a string/number seed into a reproducible stream of numbers so that combat,
 * loot, maps and sigils replay identically from the same seed.
 */

/** FNV-1a-style string hash producing a 32-bit unsigned seed. Pure; same input => same output. */
export function hashSeed(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // final avalanche so that near-identical strings diverge
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max] inclusive. Throws RangeError unless min <= max and both are safe integers. */
  int(min: number, max: number): number;
  /** Picks one element. Throws RangeError on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** Serializable state, restorable with `createRng(state)`. */
  readonly state: number;
}

/** mulberry32 generator. Accepts a string seed (hashed) or a numeric 32-bit state. */
export function createRng(seed: string | number): Rng {
  let a = typeof seed === "string" ? hashSeed(seed) : seed >>> 0;
  const rng: Rng = {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
        throw new RangeError(`rng.int needs safe integers with min<=max, got ${min}..${max}`);
      }
      return min + Math.floor(rng.next() * (max - min + 1));
    },
    pick(items) {
      if (items.length === 0) throw new RangeError("rng.pick on empty array");
      return items[Math.floor(rng.next() * items.length)] as never;
    },
    get state() {
      return a;
    },
  };
  return rng;
}
