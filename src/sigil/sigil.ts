/**
 * Procedural item icons.
 *
 * One job: derive a deterministic 8x8 pixel icon from an item's identity (name, kind, rarity) so every item in the game has its
 * own recognisable emblem rendered through the pixel pipeline. Same input => same output, always. Higher rarity => richer metal.
 */
import { hashSeed } from "../engine/rng.js";
import { type PixelBuf } from "../ui/pixel.js";
import { itemSprite } from "../ui/sprites.js";

export interface SigilInput {
  readonly name: string;
  /** Free-form category such as "weapon", "potion", "ring". Different kinds pick different base shapes. */
  readonly kind: string;
  /** Higher rarity => richer metal and brighter gems. */
  readonly rarity: "common" | "uncommon" | "rare" | "very rare" | "legendary" | "artifact" | "varies";
}

export interface Sigil {
  /** The 8x8 pixel emblem, drawn through the half-block pipeline (see PixelIcon). */
  readonly icon: PixelBuf;
  /** Stable 8-hex id of the sigil, usable for caching. */
  readonly id: string;
}

/**
 * Builds the sigil. Pre: name non-empty. Post: the icon is 8x8; equal inputs give equal icons and ids.
 * Throws Error on an empty name.
 */
export function generateSigil(input: SigilInput): Sigil {
  if (input.name.trim() === "") throw new Error("sigil requires a non-empty item name");
  return { icon: itemSprite(input.name, input.kind, input.rarity), id: hashSeed(`${input.name.toLowerCase()}|${input.kind.toLowerCase()}|${input.rarity}`).toString(16).padStart(8, "0") };
}
