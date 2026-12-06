/**
 * Hero creation screen: name, race, class, background, then a summary to confirm.
 *
 * One job: collect the four `HeroChoices` with keyboard menus. Everything else (ability scores, skills, kit) is decided by
 * `game/create.buildHero`, so this screen cannot produce an invalid character.
 */
import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import type { GameData } from "../engine/data.js";
import { type HeroChoices, playableBackgrounds, playableClasses, playableRaces } from "../game/create.js";
import { Menu } from "./Menu.js";
import type { Look } from "./theme.js";

const NAMES = ["Ardin", "Brynn", "Caro", "Dessa", "Edric", "Fenna", "Garrick", "Hale", "Isolde", "Joren", "Kestrel", "Lyra", "Maren", "Nolan", "Orla", "Pike", "Quill", "Rhea", "Soren", "Tamsin"];

/** A random default name from `pick` (0..1). Pure. */
export function suggestName(pick: number): string {
  return NAMES[Math.min(NAMES.length - 1, Math.floor(pick * NAMES.length))] as string;
}

type Step = "name" | "race" | "class" | "background" | "confirm";

export interface CreateProps {
  readonly data: GameData;
  readonly look: Look;
  readonly onDone: (c: HeroChoices) => void;
  readonly onCancel: () => void;
}

export function Create({ data, look, onDone, onCancel }: CreateProps): React.ReactElement {
  const [step, setStep] = useState<Step>("name");
  const [name, setName] = useState(() => suggestName(Math.random()));
  const [typing, setTyping] = useState("");
  const [raceName, setRace] = useState("");
  const [className, setClass] = useState("");
  const [backgroundName, setBackground] = useState("");

  useInput((input, key) => {
    if (key.escape) { onCancel(); return; }
    if (key.return) { setName((typing.trim() || name).slice(0, 24)); setStep("race"); return; }
    if (key.backspace || key.delete) { setTyping((t) => t.slice(0, -1)); return; }
    if (input && !key.ctrl && !key.meta && typing.length < 24) setTyping((t) => t + input);
  }, { isActive: step === "name" });

  if (step === "name") {
    return (
      <Box flexDirection="column">
        <Text bold>Name your hero</Text>
        <Text>&gt; {typing}<Text dimColor>{typing === "" ? name : ""}</Text>_</Text>
        <Text dimColor>Type a name, Enter to accept (empty keeps {name}), Esc to go back.</Text>
      </Box>
    );
  }
  const back = (to: Step) => () => setStep(to);
  if (step === "race") {
    return <Menu look={look} title={`${name}: choose a race`} onCancel={back("name")} maxRows={14}
      items={playableRaces(data).map((r) => ({ label: r, value: r }))} onSelect={(v) => { setRace(v); setStep("class"); }} />;
  }
  if (step === "class") {
    return <Menu look={look} title={`${name} the ${raceName}: choose a class`} onCancel={back("race")} maxRows={14}
      items={playableClasses(data).map((c) => {
        const def = data.classes.require(c);
        return { label: c, value: c, hint: `d${def.hitDie}, ${def.primaryAbilities.join("/")}${def.spellcasting && def.spellcasting.kind !== "none" ? ", caster" : ""}` };
      })} onSelect={(v) => { setClass(v); setStep("background"); }} />;
  }
  if (step === "background") {
    return <Menu look={look} title="Choose a background" onCancel={back("class")} maxRows={14}
      items={playableBackgrounds(data).map((b) => ({ label: b, value: b }))} onSelect={(v) => { setBackground(v); setStep("confirm"); }} />;
  }
  return (
    <Box flexDirection="column">
      <Text bold>{name}, {raceName} {className} ({backgroundName})</Text>
      <Text dimColor>Scores, skills and starting kit are chosen for the class. Death is permanent.</Text>
      <Menu look={look} onCancel={back("background")} items={[{ label: "Descend into the dungeon", value: "go" }, { label: "Change background", value: "back" }]}
        onSelect={(v) => (v === "go" ? onDone({ name, raceName, className, backgroundName }) : setStep("background"))} />
    </Box>
  );
}
