/**
 * Reusable parts of the new-hero wizard: a pick-N list (equipment options, cantrips, spells, languages) and the
 * "Details" form (alignment, looks, personality from the book's suggested characteristics, backstory).
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { CharacterProfile } from "../../engine/character.js";
import type { BackgroundCharacteristics } from "../../engine/data.js";
import { SelectList, TextInput, listKey, useKeys, type ListItem } from "../components.js";
import { type Color, type Glyphs, wrap } from "../theme.js";

export interface PickItem { value: string; label: string; hint?: string; disabled?: boolean }

/**
 * Choose exactly `count` of `items`. With count 1, Enter picks the highlighted row; otherwise Space toggles and Enter confirms.
 * Pre: items non-empty. Post: onSubmit gets exactly `count` distinct values, never a disabled one.
 * Esc is left to the parent (the wizard goes back a step).
 */
export function PickList(props: {
  heading: string; items: readonly PickItem[]; count: number; initial?: readonly string[]; initialIndex?: number;
  width: number; height: number; g: Glyphs; describe?: (value: string) => string[]; onSubmit: (values: string[]) => void;
}): ReactNode {
  const { items, count, width, height, g } = props;
  const [idx, setIdx] = useState(Math.min(props.initialIndex ?? 0, Math.max(0, items.length - 1)));
  const [picked, setPicked] = useState<string[]>([...(props.initial ?? [])]);
  const [err, setErr] = useState<string | null>(null);
  const single = count === 1;

  useKeys((input, key) => {
    const ni = listKey(input, key, idx, items.length);
    if (ni !== null) { setIdx(ni); setErr(null); return; }
    const item = items[idx];
    if (!item) return;
    if (!single && input === " ") {
      if (item.disabled) return;
      setErr(null);
      setPicked((p) => (p.includes(item.value) ? p.filter((x) => x !== item.value) : p.length < count ? [...p, item.value] : p));
      return;
    }
    if (!key.return) return;
    if (single) {
      if (item.disabled) { setErr("That option is not available to you."); return; }
      props.onSubmit([item.value]);
      return;
    }
    if (picked.length !== count) { setErr(`Choose exactly ${count} (${picked.length} chosen).`); return; }
    props.onSubmit(picked);
  });

  const listW = Math.max(26, Math.min(44, Math.floor((width - 4) * 0.45)));
  const detW = Math.max(20, width - 6 - listW);
  const rows: ListItem[] = items.map((it) => ({
    label: it.label, ...(it.hint ? { hint: it.hint } : {}), ...(it.disabled ? { disabled: true } : {}), marked: picked.includes(it.value),
  }));
  const lines = props.describe && items[idx] ? props.describe(items[idx].value).flatMap((l) => wrap(l, detW)) : [];
  return (
    <Box flexDirection="column">
      <Text color="yellow" wrap="truncate">{single ? props.heading : `${props.heading} (${picked.length}/${count})`}</Text>
      <Box flexDirection="row" marginTop={1}>
        <SelectList items={rows} index={idx} height={Math.max(3, height - 3)} width={listW} g={g} />
        <Box flexDirection="column" width={detW} marginLeft={2} overflow="hidden">
          {lines.slice(0, Math.max(3, height - 3)).map((l, i) => <Text key={`${i}`} wrap="truncate">{l}</Text>)}
        </Box>
      </Box>
      {err ? <Text color="red">{err}</Text> : null}
    </Box>
  );
}

export const ALIGNMENTS: readonly string[] = [
  "Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral", "Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil",
];

type TextField = "age" | "height" | "weight" | "eyes" | "hair" | "skin" | "appearance" | "backstory";
type TableField = "trait" | "ideal" | "bond" | "flaw";
type Row = { key: "alignment"; label: string } | { key: TextField; label: string } | { key: TableField; label: string };
const ROWS: readonly Row[] = [
  { key: "alignment", label: "Alignment" }, { key: "age", label: "Age" }, { key: "height", label: "Height" }, { key: "weight", label: "Weight" },
  { key: "eyes", label: "Eyes" }, { key: "hair", label: "Hair" }, { key: "skin", label: "Skin" },
  { key: "trait", label: "Trait" }, { key: "ideal", label: "Ideal" }, { key: "bond", label: "Bond" }, { key: "flaw", label: "Flaw" },
  { key: "appearance", label: "Appearance" }, { key: "backstory", label: "Backstory" },
];

/** The book's suggested lines for a table field ("Tradition. ... (Lawful)" for ideals). Empty when the background has none. */
export function suggestions(table: BackgroundCharacteristics | undefined, key: TableField): string[] {
  if (!table) return [];
  switch (key) {
    case "trait": return table.traits;
    case "bond": return table.bonds;
    case "flaw": return table.flaws;
    case "ideal": return table.ideals.map((i) => `${i.text} (${i.alignment})`);
  }
}

/**
 * The Details form. Up/down choose a row; left/right step through the book's suggestions (alignment, trait, ideal, bond, flaw);
 * Enter edits the row as free text; Enter on "Continue" submits. Every field is optional.
 * Pre: none. Post: onChange receives the full updated profile after every edit; onSubmit fires only from the Continue row.
 */
export function DetailsForm(props: {
  profile: CharacterProfile; table: BackgroundCharacteristics | undefined; onChange: (p: CharacterProfile) => void; onSubmit: () => void;
  /** Esc while not editing a field. */
  onBack: () => void;
  width: number; height: number; g: Glyphs;
}): ReactNode {
  const { profile, table, width, height, g } = props;
  const [idx, setIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [cursor, setCursor] = useState<Record<string, number>>({});
  const total = ROWS.length + 1;
  const row = ROWS[idx];

  const options = (r: Row): readonly string[] => (r.key === "alignment" ? ALIGNMENTS : r.key === "trait" || r.key === "ideal" || r.key === "bond" || r.key === "flaw" ? suggestions(table, r.key) : []);
  const set = (key: Row["key"], value: string): void => props.onChange({ ...profile, [key]: value });

  useKeys((input, key) => {
    if (editing) return;
    if (key.escape) { props.onBack(); return; }
    const ni = listKey(input, key, idx, total);
    if (ni !== null) { setIdx(ni); return; }
    if (!row) { if (key.return) props.onSubmit(); return; }
    const opts = options(row);
    if ((key.leftArrow || key.rightArrow) && opts.length > 0) {
      const cur = cursor[row.key] ?? -1;
      const n = (cur + (key.rightArrow ? 1 : -1) + opts.length) % opts.length;
      setCursor({ ...cursor, [row.key]: n });
      set(row.key, opts[n] as string);
      return;
    }
    if (key.return && row.key !== "alignment") setEditing(true);
    else if (key.return) { const cur = cursor["alignment"] ?? -1; const n = (cur + 1) % ALIGNMENTS.length; setCursor({ ...cursor, alignment: n }); set("alignment", ALIGNMENTS[n] as string); }
  });

  const w = Math.max(30, width - 8);
  const items: ListItem[] = [
    ...ROWS.map((r): ListItem => ({ label: `${r.label.padEnd(10)} ${profile[r.key] ?? "-"}`, ...(profile[r.key] ? {} : { color: "gray" as Color }) })),
    { label: "Continue", color: "greenBright" as Color },
  ];
  const hint = row && options(row).length > 0 ? `Left/right: suggestions from the book (${options(row).length}). Enter: write your own.` : row ? "Enter: write it yourself." : "Enter: begin.";
  return (
    <Box flexDirection="column">
      <Text color="yellow">Who is your hero? Fill in what you like; everything here is optional and the GM will use it.</Text>
      <Box marginTop={1}><SelectList items={items} index={idx} height={Math.max(4, Math.min(total, height - 5))} width={w} g={g} /></Box>
      {editing && row ? (
        <Box><Text color="cyanBright">{`${row.label}: `}</Text>
          <TextInput value={profile[row.key] ?? ""} onChange={(v) => set(row.key, v)} onSubmit={() => setEditing(false)} onCancel={() => setEditing(false)} maxLength={400} width={Math.max(20, w - 14)} />
        </Box>
      ) : <Text color="gray" wrap="truncate">{hint}</Text>}
      {!editing && row && profile[row.key] ? wrap(profile[row.key] as string, w).slice(0, 3).map((l, i) => <Text key={`${i}`} color="white">{l}</Text>) : null}
    </Box>
  );
}

