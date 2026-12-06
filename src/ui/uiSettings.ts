/**
 * Display preferences that are not AI settings (those live in the AI config file): how dice animate. Stored as settings.json in
 * the game's data directory next to the save. A missing or unreadable file means defaults; it never blocks the game.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type DiceSpeed = "full" | "fast" | "off";
export const DICE_SPEEDS: readonly DiceSpeed[] = ["full", "fast", "off"];

export interface UiSettings { dice: DiceSpeed }
export const DEFAULT_UI_SETTINGS: UiSettings = { dice: "full" };

export function loadUiSettings(dir: string): UiSettings {
  const path = join(dir, "settings.json");
  if (!existsSync(path)) return { ...DEFAULT_UI_SETTINGS };
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<UiSettings>;
    return { dice: DICE_SPEEDS.includes(raw.dice as DiceSpeed) ? (raw.dice as DiceSpeed) : DEFAULT_UI_SETTINGS.dice };
  } catch {
    return { ...DEFAULT_UI_SETTINGS };
  }
}

export function saveUiSettings(dir: string, s: UiSettings): void {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "settings.json");
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`, "utf8");
  renameSync(tmp, path);
}
