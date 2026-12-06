/**
 * New-hero wizard: name, race, class, background, ability scores (standard array or point buy), racial picks, class skills,
 * Fighting Style and Draconic Ancestry when the class or race has one at 1st level, campaign, then a review. Every option comes from the loaded book data; nothing is invented here.
 */
import { Box, Text } from "ink";
import { type ReactNode, useMemo, useState } from "react";
import { ABILITIES, type Ability } from "../../data/schema.js";
import { resolveRaceBonuses } from "../../engine/character.js";
import { createRng } from "../../engine/rng.js";
import { abilityMod } from "../../engine/tables.js";
import { type FightingStyle, STYLE_TEXT, ancestryOptions, fightingStyleOptions } from "../../engine/featureRules.js";
import { newGame } from "../../game/newgame.js";
import { classSkillPool, companionName, POINT_BUY_BUDGET, POINT_BUY_COST, pointBuySpent, raceMenu, racialChoiceCount, standardArrayFor, withRacialBonuses } from "../../game/party.js";
import type { GameState } from "../../game/state.js";
import { useKeys, Frame, type ListItem, SelectList, TextInput, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { bookShort, type Color, signed, wrap } from "../theme.js";

type Step = "name" | "race" | "class" | "background" | "method" | "scores" | "racial" | "skills" | "style" | "ancestry" | "campaign" | "review";
const NAMES: Record<Ability, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const title = (s: string): string => s.replace(/\b\w/g, (m) => m.toUpperCase());

export function Create(props: { onDone: (gs: GameState) => void; onCancel: () => void }): ReactNode {
  const { data, glyphs: g, seed } = useSvc();
  const { width, height } = useScreenSize();
  const races = useMemo(() => raceMenu(data), [data]);
  const classes = useMemo(() => [...data.classes.list()].sort((a, b) => a.name.localeCompare(b.name)), [data]);
  const backgrounds = useMemo(() => [...data.backgrounds.list()].sort((a, b) => a.name.localeCompare(b.name)), [data]);
  const campaigns = useMemo(() => [...data.campaigns.list()], [data]);
  const rng = useMemo(() => createRng(seed ?? `${Date.now()}`), [seed]);

  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState("");
  const [raceI, setRaceI] = useState(0);
  const [classI, setClassI] = useState(0);
  const [bgI, setBgI] = useState(0);
  const [method, setMethod] = useState<"array" | "buy">("array");
  const [scores, setScores] = useState<Record<Ability, number> | null>(null);
  const [swapFrom, setSwapFrom] = useState<Ability | null>(null);
  const [picks, setPicks] = useState<Ability[]>([]);
  const [skills, setSkills] = useState<string[]>([]);
  const [campI, setCampI] = useState(0);
  const [styleI, setStyleI] = useState(0);
  const [ancI, setAncI] = useState(0);
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const race = races[raceI];
  const cls = classes[classI];
  const bg = backgrounds[bgI];
  const choiceCount = race ? racialChoiceCount(data, race.name) : 0;
  const bgSkills = (bg?.skills ?? []).map((s) => s.toLowerCase());
  const pool = cls ? classSkillPool(cls).filter((s) => !bgSkills.includes(s.toLowerCase())) : [];
  const need = cls?.skillChoices.count ?? 0;
  const styles: FightingStyle[] = cls && cls.features.some((f) => f.name === "Fighting Style" && f.level === 1) ? fightingStyleOptions(data, cls.name) : [];
  const ancestries = race ? ancestryOptions(data, race.name) : [];
  const ORDER: Step[] = (["name", "race", "class", "background", "method", "scores", "racial", "skills", "style", "ancestry", "campaign", "review"] as Step[])
    .filter((x) => (x !== "racial" || choiceCount > 0) && (x !== "style" || styles.length > 0) && (x !== "ancestry" || ancestries.length > 0));
  const after = (s: Step): Step => ORDER[ORDER.indexOf(s) + 1] as Step;

  const go = (s: Step, i = 0): void => { setStep(s); setIdx(i); setErr(null); };
  const next: Record<Step, () => void> = {
    name: () => go("race", raceI),
    race: () => go("class", classI),
    class: () => go("background", bgI),
    background: () => go("method", method === "array" ? 0 : 1),
    method: () => { if (cls) setScores(method === "array" ? standardArrayFor(cls) : { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }); setSwapFrom(null); go("scores"); },
    scores: () => {
      if (method === "buy" && scores && pointBuySpent(scores) > POINT_BUY_BUDGET) { setErr("Over the 27-point budget."); return; }
      setPicks([]);
      if (choiceCount > 0) go("racial"); else { setSkills([]); go("skills"); }
    },
    racial: () => { if (picks.length !== choiceCount) { setErr(`Pick ${choiceCount} different abilities.`); return; } setSkills([]); go("skills"); },
    skills: () => { if (skills.length !== need) { setErr(`Choose exactly ${need} skills.`); return; } const n = after("skills"); go(n, n === "style" ? styleI : n === "ancestry" ? ancI : campI); },
    style: () => { const n = after("style"); go(n, n === "ancestry" ? ancI : campI); },
    ancestry: () => go("campaign", campI),
    campaign: () => go("review"),
    review: () => {
      if (!race || !cls || !bg || !scores) return;
      try {
        const gs = newGame(data, {
          seed: seed ?? `${Date.now()}`, name: name.trim() || companionName(rng, []), raceName: race.name, className: cls.name, backgroundName: bg.name,
          abilities: scores, classSkills: skills, racialChoices: picks,
          ...(styles.length > 0 ? { fightingStyle: styles[styleI] } : {}), ...(ancestries.length > 0 ? { ancestry: ancestries[ancI]?.dragon } : {}),
          ...(campI > 0 && campaigns[campI - 1] ? { campaignId: campaigns[campI - 1]?.id } : {}),
        });
        props.onDone(gs);
      } catch (e) { setErr((e as Error).message); }
    },
  };
  const back = (): void => {
    if (step === "name") { props.onCancel(); return; }
    const prev = ORDER[ORDER.indexOf(step) - 1] as Step;
    go(prev, prev === "style" ? styleI : prev === "ancestry" ? ancI : 0);
  };

  const listLen = (): number => {
    switch (step) {
      case "race": return races.length;
      case "class": return classes.length;
      case "background": return backgrounds.length;
      case "method": return 2;
      case "scores": case "racial": return ABILITIES.length;
      case "skills": return pool.length;
      case "style": return styles.length;
      case "ancestry": return ancestries.length;
      case "campaign": return campaigns.length + 1;
      default: return 0;
    }
  };

  useKeys((input, key) => {
    if (step === "name") return; // TextInput owns the keyboard
    if (key.escape) { back(); return; }
    const ni = listKey(input, key, idx, listLen());
    if (ni !== null) {
      setIdx(ni);
      if (step === "race") setRaceI(ni);
      if (step === "class") setClassI(ni);
      if (step === "background") setBgI(ni);
      if (step === "method") setMethod(ni === 0 ? "array" : "buy");
      if (step === "campaign") setCampI(ni);
      if (step === "style") setStyleI(ni);
      if (step === "ancestry") setAncI(ni);
      return;
    }
    const a = ABILITIES[idx] as Ability;
    if (step === "scores" && scores) {
      if (method === "buy" && (key.leftArrow || key.rightArrow || input === "-" || input === "+" || input === "=")) {
        const d = key.rightArrow || input === "+" || input === "=" ? 1 : -1;
        const v = scores[a] + d;
        if (POINT_BUY_COST[v] === undefined) return;
        const trial = { ...scores, [a]: v };
        if (pointBuySpent(trial) > POINT_BUY_BUDGET) { setErr("That would exceed the budget."); return; }
        setErr(null);
        setScores(trial);
        return;
      }
      if (method === "array" && input === " ") {
        if (!swapFrom) { setSwapFrom(a); return; }
        setScores({ ...scores, [swapFrom]: scores[a], [a]: scores[swapFrom] });
        setSwapFrom(null);
        return;
      }
    }
    if (step === "racial" && input === " ") {
      setErr(null);
      setPicks((p) => (p.includes(a) ? p.filter((x) => x !== a) : p.length < choiceCount ? [...p, a] : p));
      return;
    }
    if (step === "skills" && input === " ") {
      const s = pool[idx];
      if (!s) return;
      setErr(null);
      setSkills((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length < need ? [...p, s] : p));
      return;
    }
    if (key.return) next[step]();
  });

  const listW = Math.max(26, Math.min(40, Math.floor((width - 4) * 0.38)));
  const detW = Math.max(20, width - 6 - listW);
  const bodyH = Math.max(4, height - 6);
  const stepNo = ORDER.indexOf(step) + 1;
  const footer: [string, string][] = step === "name"
    ? [["Enter", "next (empty: random name)"], ["Esc", "back"]]
    : [["up/down", "choose"], ...(step === "scores" ? [[method === "buy" ? "left/right" : "Space", method === "buy" ? "lower/raise" : "pick two to swap"] as [string, string]] : []), ...(step === "racial" || step === "skills" ? [["Space", "toggle"] as [string, string]] : []), ["Enter", step === "review" ? "begin" : "next"], ["Esc", "back"]];

  const detail = (lines: { text: string; color?: Color; bold?: boolean }[]): ReactNode => (
    <Box flexDirection="column" width={detW} marginLeft={2} overflow="hidden">
      {lines.slice(0, bodyH).map((l, i) => <Text key={`${i}`} {...(l.color ? { color: l.color } : {})} bold={l.bold ?? false} wrap="truncate">{l.text}</Text>)}
    </Box>
  );
  const para = (t: string, color?: Color): { text: string; color?: Color }[] => wrap(t, detW).map((x) => ({ text: x, ...(color ? { color } : {}) }));

  let body: ReactNode = null;
  if (step === "name") {
    body = (
      <Box flexDirection="column">
        <Text>What is your hero called?</Text>
        <Box marginTop={1}><Text color="cyanBright">{"> "}</Text><TextInput value={name} onChange={setName} onSubmit={() => next.name()} onCancel={back} placeholder="leave empty for a random name" maxLength={24} width={Math.min(40, width - 8)} /></Box>
      </Box>
    );
  } else if (step === "race" && race) {
    const b = resolveRaceBonuses(data, race.name);
    const asi = Object.entries(b.asi).map(([k, v]) => (k === "choice" ? `+1 to ${v} of your choice` : `${k.toUpperCase()} ${signed(v)}`)).join(", ");
    body = (
      <Box flexDirection="row">
        <SelectList items={races.map((r): ListItem => ({ label: r.parent ? `  ${r.name}` : r.name, hint: bookShort(r.source.book) }))} index={idx} height={bodyH} width={listW} g={g} />
        {detail([{ text: race.name, color: "cyanBright", bold: true }, { text: `${race.size}, speed ${b.speed} ft.  ${asi || "no ability increase"}`, color: "yellow" }, ...para(race.summary), { text: "" }, ...b.traits.map((t) => ({ text: `${g.bullet} ${t}`, color: "gray" as Color }))])}
      </Box>
    );
  } else if (step === "class" && cls) {
    body = (
      <Box flexDirection="row">
        <SelectList items={classes.map((c): ListItem => ({ label: c.name, hint: `d${c.hitDie}` }))} index={idx} height={bodyH} width={listW} g={g} />
        {detail([{ text: cls.name, color: "cyanBright", bold: true }, { text: `Hit die d${cls.hitDie}. Saves: ${cls.savingThrows.map((s) => s.toUpperCase()).join(", ")}. ${cls.spellcasting && cls.spellcasting.kind !== "none" ? `Casts with ${cls.spellcasting.ability.toUpperCase()}.` : "No spellcasting."}`, color: "yellow" }, ...para(cls.summary), { text: "" }, ...cls.features.filter((f) => f.level <= 3).map((f) => ({ text: `L${f.level} ${f.name}`, color: "gray" as Color }))])}
      </Box>
    );
  } else if (step === "background" && bg) {
    body = (
      <Box flexDirection="row">
        <SelectList items={backgrounds.map((b): ListItem => ({ label: b.name, hint: bookShort(b.source.book) }))} index={idx} height={bodyH} width={listW} g={g} />
        {detail([{ text: bg.name, color: "cyanBright", bold: true }, { text: `Skills: ${bg.skills.join(", ")}`, color: "yellow" }, ...para(bg.summary), { text: "" }, { text: `Feature: ${bg.feature.name}`, color: "green" }, ...para(bg.feature.text, "gray")])}
      </Box>
    );
  } else if (step === "method") {
    body = (
      <Box flexDirection="column">
        <SelectList items={[{ label: "Standard array", hint: "15 14 13 12 10 8, placed for your class" }, { label: "Point buy", hint: "27 points, scores 8 to 15" }]} index={idx} height={2} width={Math.min(70, width - 6)} g={g} />
        <Box marginTop={1}><Text color="gray">Both methods are from the Player's Handbook, chapter 1.</Text></Box>
      </Box>
    );
  } else if (step === "scores" && scores && race) {
    const final = withRacialBonuses(data, race.name, scores);
    body = (
      <Box flexDirection="column">
        {method === "buy" ? <Text color={pointBuySpent(scores) > POINT_BUY_BUDGET ? "red" : "yellow"}>{`Points spent: ${pointBuySpent(scores)} / ${POINT_BUY_BUDGET}`}</Text> : <Text color="yellow">{swapFrom ? `Swapping ${NAMES[swapFrom]}: pick the other ability and press Space.` : "Space on two abilities swaps their scores."}</Text>}
        <Box marginTop={1}>
          <SelectList items={ABILITIES.map((a): ListItem => ({ label: `${NAMES[a].padEnd(13)} ${String(scores[a]).padStart(2)}  with race ${String(final[a]).padStart(2)} (${signed(abilityMod(final[a]))})`, marked: swapFrom === a, ...(cls?.primaryAbilities.includes(a) ? { color: "greenBright" as Color } : {}) }))} index={idx} height={6} width={Math.min(60, width - 6)} g={g} />
        </Box>
        <Text color="gray">{`Green: ${cls?.name ?? "class"} primary abilities.`}</Text>
      </Box>
    );
  } else if (step === "racial" && scores && race) {
    const final = withRacialBonuses(data, race.name, scores, picks);
    body = (
      <Box flexDirection="column">
        <Text color="yellow">{`${race.name}: choose ${choiceCount} different abilities to raise by 1 (${picks.length}/${choiceCount}).`}</Text>
        <Box marginTop={1}>
          <SelectList items={ABILITIES.map((a): ListItem => ({ label: `${NAMES[a].padEnd(13)} ${String(final[a]).padStart(2)}`, marked: picks.includes(a) }))} index={idx} height={6} width={Math.min(50, width - 6)} g={g} />
        </Box>
      </Box>
    );
  } else if (step === "skills" && cls) {
    body = (
      <Box flexDirection="column">
        <Text color="yellow">{`Choose ${need} ${cls.name} skills (${skills.length}/${need}). From ${bg?.name ?? "background"}: ${bg?.skills.join(", ") ?? ""}.`}</Text>
        <Box marginTop={1}>
          <SelectList items={pool.map((s): ListItem => ({ label: title(s), marked: skills.includes(s) }))} index={idx} height={Math.min(bodyH - 2, Math.max(3, pool.length))} width={Math.min(40, width - 6)} g={g} />
        </Box>
      </Box>
    );
  } else if (step === "style" && cls) {
    const st = styles[styleI];
    body = (
      <Box flexDirection="row">
        <SelectList items={styles.map((x): ListItem => ({ label: x }))} index={idx} height={bodyH} width={listW} g={g} />
        {detail([{ text: `${cls.name} fighting style`, color: "cyanBright", bold: true }, ...(st ? para(STYLE_TEXT[st]) : []), { text: "" }, { text: "You keep this style for good.", color: "gray" }])}
      </Box>
    );
  } else if (step === "ancestry" && race) {
    const a = ancestries[ancI];
    body = (
      <Box flexDirection="row">
        <SelectList items={ancestries.map((x): ListItem => ({ label: x.dragon, hint: `${x.damage} ${x.shape}` }))} index={idx} height={bodyH} width={listW} g={g} />
        {detail(a ? [{ text: `${a.dragon} dragon ancestry`, color: "cyanBright", bold: true }, ...para(`Breath weapon: ${a.damage} damage in a ${a.shape === "line" ? "5 by 30 ft. line" : "15 ft. cone"}, ${a.save.toUpperCase()} save for half. You resist ${a.damage} damage.`)] : [])}
      </Box>
    );
  } else if (step === "campaign") {
    const c = campI > 0 ? campaigns[campI - 1] : undefined;
    body = (
      <Box flexDirection="row">
        <SelectList items={[{ label: "Random", hint: "let fate choose" }, ...campaigns.map((x): ListItem => ({ label: x.title, hint: x.levelRange }))]} index={idx} height={bodyH} width={listW} g={g} />
        {detail(c ? [{ text: c.title, color: "cyanBright", bold: true }, { text: `${bookShort(c.book)}, levels ${c.levelRange}`, color: "yellow" }, ...para(c.premise)] : [{ text: "A campaign from the books is picked at random. It sets the story, the floors' encounters and the villain.", color: "gray" }])}
      </Box>
    );
  } else if (step === "review" && race && cls && bg && scores) {
    const final = withRacialBonuses(data, race.name, scores, picks);
    body = (
      <Box flexDirection="column">
        <Text color="cyanBright" bold>{`${name.trim() || "(random name)"}, ${race.name} ${cls.name}, ${bg.name}`}</Text>
        <Text>{ABILITIES.map((a) => `${a.toUpperCase()} ${final[a]}`).join("  ")}</Text>
        <Text>{`Skills: ${[...skills, ...(bg.skills)].map(title).join(", ")}`}</Text>
        {styles.length > 0 ? <Text>{`Fighting style: ${styles[styleI]}`}</Text> : null}
        {ancestries.length > 0 ? <Text>{`Draconic ancestry: ${ancestries[ancI]?.dragon} (${ancestries[ancI]?.damage})`}</Text> : null}
        <Text>{`Campaign: ${campI > 0 ? campaigns[campI - 1]?.title ?? "random" : "random"}`}</Text>
        <Box marginTop={1}><Text color="gray">Two companions join you. Death is permanent: a fallen hero is gone, and the run ends when you fall.</Text></Box>
        <Text color="greenBright">Press Enter to begin the descent.</Text>
      </Box>
    );
  }

  return (
    <Frame title={`New hero (${stepNo}/${ORDER.length})`} g={g} width={width} height={height} color="cyanBright" footer={footer}>
      {body}
      {err ? <Text color="red">{err}</Text> : null}
    </Frame>
  );
}
