/** What every screen needs from the outside world, passed down by React context: data, glyphs, storage dirs, memory, the GM. */
import { createContext, useContext } from "react";
import type { GameData } from "../engine/data.js";
import type { Narrator } from "../gm/narrator.js";
import type { MemoryStore } from "../memory/index.js";
import type { Glyphs } from "./theme.js";
import type { UiSettings } from "./uiSettings.js";

export interface Services {
  data: GameData;
  glyphs: Glyphs;
  /** Directory for the save, settings and memory (null: the OS default). */
  saveDir: string | undefined;
  /** Directory for the AI config (null: the OS default). */
  configDir: string | undefined;
  store: MemoryStore | null;
  narrator: Narrator;
  ui: UiSettings;
  setUi: (s: UiSettings) => void;
  /** Rebuilds the GM provider from the config file (after Settings changed it). */
  reloadProvider: () => Promise<void>;
  /** Problems worth showing once (memory unreadable, provider misconfigured). */
  warnings: readonly string[];
  /** Seed from --seed, used for the next new game. */
  seed: string | undefined;
}

export const SvcContext = createContext<Services | null>(null);

export function useSvc(): Services {
  const s = useContext(SvcContext);
  if (!s) throw new Error("Services context missing");
  return s;
}
