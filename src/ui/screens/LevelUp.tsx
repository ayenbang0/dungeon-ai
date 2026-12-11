/**
 * The hero's level-up choices: a Fighting Style when the class gains one, a subclass when the class reaches its subclass level, the class options of
 * classOptions.ts (Warlock Pact Boon and Eldritch Invocations, Sorcerer Metamagic, Battle Master maneuvers), and Ability Score Improvements (+2 to one
 * score or +1 to two, none above 20). Companions choose for themselves.
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import type { Ability } from "../../data/schema.js";
import { applyAsi } from "../../engine/character.js";
import { abilityMod } from "../../engine/tables.js";
import { STYLE_TEXT, chooseFightingStyle, fightingStyleOptions } from "../../engine/featureRules.js";
import { pendingChoices } from "../../game/battle.js";
import { type OptionKind, classOptions, learnOption, optionScopeLabel, prereqBlock } from "../../engine/classOptions.js";
import { chooseSubclass } from "../../game/party.js";
import { pc } from "../../game/state.js";
import { useKeys, Frame, SelectList, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { bookShort, type Color, signed, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];
const NAMES: Record<Ability, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

export function LevelUp(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const { data, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const hero = pc(api.gs);
  const pend = pendingChoices(data, api.gs);
  const subs = data.subclasses.list().filter((s) => s.className.toLowerCase() === hero.className.toLowerCase());
  const [idx, setIdx] = useState(0);
  const [picks, setPicks] = useState<Ability[]>([]);
  const [note, setNote] = useState<{ text: string; color: Color } | null>(null);
  const [, setV] = useState(0);
  const styles = fightingStyleOptions(data, hero.className, hero.subclassName);
  const optKind: OptionKind | undefined = (["pact", "metamagic", "invocation", "maneuver"] as const).find((k) => pend.options[k] > 0);
  const stage: "style" | "subclass" | "option" | "asi" | "done" = pend.fightingStyle ? "style" : pend.subclass ? "subclass" : optKind ? "option" : pend.asi ? "asi" : "done";
  // Every option of the kind, ones the hero cannot take yet greyed out with the reason (prerequisites, already known).
  const opts = optKind ? classOptions(data, optKind) : [];

  useKeys((input, key) => {
    if (stage === "done") { if (key.return || key.escape) api.close(); return; }
    if (key.escape) { api.close(); return; }
    const len = stage === "style" ? styles.length : stage === "subclass" ? subs.length : stage === "option" ? opts.length : ABILITIES.length;
    const ni = listKey(input, key, idx, len);
    if (ni !== null) { setIdx(ni); return; }
    if (stage === "style" && key.return) {
      const st = styles[idx];
      if (!st) return;
      try { chooseFightingStyle(data, hero, st); setNote({ text: `${hero.name} adopts the ${st} style.`, color: "green" }); } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
      setIdx(0);
      setV((v) => v + 1);
      return;
    }
    if (stage === "option" && key.return && optKind) {
      const o = opts[idx];
      if (!o) return;
      try { learnOption(data, hero, optKind, o.name); setNote({ text: `${hero.name} learns ${optKind === "pact" ? `Pact of the ${o.name}` : o.name}.`, color: "green" }); setIdx(0); } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
      setV((v) => v + 1);
      return;
    }
    if (stage === "subclass" && key.return) {
      const s = subs[idx];
      if (!s) return;
      try { chooseSubclass(data, hero, s.name); setNote({ text: `${hero.name} follows the ${s.name}.`, color: "green" }); } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
      setIdx(0);
      setV((v) => v + 1);
      return;
    }
    if (stage === "asi") {
      if (key.backspace || key.delete) { setPicks((p) => p.slice(0, -1)); return; }
      if (!key.return) return;
      const a = ABILITIES[idx] as Ability;
      const next = [...picks, a];
      const inc: Partial<Record<Ability, number>> = {};
      for (const x of next) inc[x] = (inc[x] ?? 0) + 1;
      if ((hero.abilities[a] + (inc[a] ?? 0)) > 20) { setNote({ text: `${NAMES[a]} cannot go above 20.`, color: "red" }); return; }
      if (next.length < 2) { setPicks(next); return; }
      try { applyAsi(hero, inc); setNote({ text: `Improved: ${Object.entries(inc).map(([k, v]) => `${k.toUpperCase()} +${v}`).join(", ")}.`, color: "green" }); } catch (e) { setNote({ text: (e as Error).message, color: "red" }); }
      setPicks([]);
      setV((v) => v + 1);
    }
  });

  const listW = Math.max(24, Math.floor((width - 4) * 0.4));
  const detW = width - 4 - listW - 2;
  if (stage === "style") {
    const st = styles[idx];
    return (
      <Frame title={`Level ${hero.level}: choose a fighting style`} g={g} width={width} height={height} color="cyanBright" footer={[["up/down", "browse"], ["Enter", "choose"], ["Esc", "later (L)"]]}>
        <Box flexDirection="row">
          <Box width={listW}><SelectList items={styles.map((x) => ({ label: x }))} index={idx} height={Math.max(3, height - 6)} width={listW} g={g} /></Box>
          <Box width={detW} marginLeft={2} flexDirection="column">
            {st ? wrap(STYLE_TEXT[st], detW).map((l, i) => <Text key={`${i}`}>{l}</Text>) : null}
          </Box>
        </Box>
        {note ? <Text color={note.color}>{note.text}</Text> : null}
      </Frame>
    );
  }
  if (stage === "subclass") {
    const s = subs[idx];
    const cls = data.classes.find(hero.className);
    return (
      <Frame title={`Level ${hero.level}: choose your ${cls?.subclassTitle ?? "subclass"}`} g={g} width={width} height={height} color="cyanBright" footer={[["up/down", "browse"], ["Enter", "choose"], ["Esc", "later (L)"]]}>
        <Box flexDirection="row">
          <Box width={listW}><SelectList items={subs.map((x) => ({ label: x.name, hint: bookShort(x.source.book) }))} index={idx} height={Math.max(3, height - 6)} width={listW} g={g} /></Box>
          <Box width={detW} marginLeft={2} flexDirection="column">
            {s ? (
              <>
                <Text bold color="cyanBright">{s.name}</Text>
                {wrap(s.summary, detW).slice(0, 6).map((l, i) => <Text key={`${i}`}>{l}</Text>)}
                {s.features.slice(0, Math.max(2, height - 14)).map((f, i) => <Text key={`f${i}`} color={f.level <= hero.level ? "greenBright" : "gray"} wrap="truncate">{`L${f.level} ${f.name}`}</Text>)}
              </>
            ) : null}
          </Box>
        </Box>
        {note ? <Text color={note.color}>{note.text}</Text> : null}
      </Frame>
    );
  }
  if (stage === "option" && optKind) {
    const o = opts[idx];
    const KIND: Record<OptionKind, string> = { pact: "a Pact Boon", metamagic: "Metamagic", invocation: "Eldritch Invocations", maneuver: "maneuvers" };
    const left = pend.options[optKind];
    const why = o ? prereqBlock(hero, o) : undefined;
    const costText = (c: number | undefined): string => (c === undefined ? "" : c < 0 ? "spell level SP" : `${c} SP`);
    return (
      <Frame title={`Level ${hero.level}: choose ${KIND[optKind]}${optKind === "pact" ? "" : ` (${left} left)`}`} g={g} width={width} height={height} color="cyanBright" footer={[["up/down", "browse"], ["Enter", "learn"], ["Esc", "later (L)"]]}>
        <Box flexDirection="row">
          <Box width={listW}>
            <SelectList items={opts.map((x) => ({ label: x.name, hint: optKind === "metamagic" ? costText(x.cost) : x.scope === "combat" ? "" : x.scope === "spell" ? "spell" : "story", disabled: prereqBlock(hero, x) !== undefined }))} index={idx} height={Math.max(3, height - 6)} width={listW} g={g} />
          </Box>
          <Box width={detW} marginLeft={2} flexDirection="column">
            {o ? (
              <>
                <Text bold color="cyanBright">{`${o.name}${o.cost !== undefined ? ` (${costText(o.cost)})` : ""}`}</Text>
                <Text color="gray">{`${bookShort(o.source.book)} p.${o.source.page}${optionScopeLabel(o) ? ` · ${optionScopeLabel(o)}` : ""}`}</Text>
                {why ? <Text color="red">{`Not available: ${why}`}</Text> : null}
                {wrap(o.text, detW).slice(0, Math.max(3, height - 12)).map((l, i) => <Text key={`${i}`}>{l}</Text>)}
              </>
            ) : null}
          </Box>
        </Box>
        {note ? <Text color={note.color}>{note.text}</Text> : null}
      </Frame>
    );
  }
  if (stage === "asi") {
    return (
      <Frame title={`Ability Score Improvement (${hero.pendingAsi} to spend)`} g={g} width={width} height={height} color="cyanBright" footer={[["up/down", "ability"], ["Enter", "+1 (twice: +2, or two abilities)"], ["Backspace", "undo"], ["Esc", "later (L)"]]}>
        <Text>{`Pick two +1s: the same ability twice for +2, or two different abilities. Chosen: ${picks.map((p) => p.toUpperCase()).join(", ") || "none"}`}</Text>
        <Box marginTop={1} width={listW}>
          <SelectList items={ABILITIES.map((a) => {
            const plus = picks.filter((p) => p === a).length;
            const v = hero.abilities[a] + plus;
            return { label: `${NAMES[a].padEnd(13)} ${String(v).padStart(2)} (${signed(abilityMod(v))})${plus ? ` +${plus}` : ""}`, disabled: v >= 20, ...(plus ? { color: "greenBright" as Color } : {}) };
          })} index={idx} height={6} width={listW} g={g} />
        </Box>
        {note ? <Text color={note.color}>{note.text}</Text> : null}
      </Frame>
    );
  }
  return (
    <Frame title="Level up" g={g} width={width} height={height} color="greenBright" footer={[["Enter", "continue"]]}>
      <Text color="greenBright">{`${hero.name} is ready: level ${hero.level}${hero.subclassName ? `, ${hero.subclassName}` : ""}.`}</Text>
      {note ? <Text color={note.color}>{note.text}</Text> : null}
    </Frame>
  );
}
