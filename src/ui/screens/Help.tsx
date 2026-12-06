/** Every key, in one place. */
import { Box, Text } from "ink";
import type { ReactNode } from "react";
import { useKeys, Frame, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";

const EXPLORE: [string, string][] = [
  ["arrows, 1-9", "move (numpad compass; Home/PgUp/End/PgDn are diagonals); walk into a monster to fight"],
  [">", "take the stairs down"], ["f", "ambush monsters that have not noticed you (group Stealth)"], ["l", "light or put out a torch/lantern"],
  [". or 5", "wait 6 seconds"], ["r / R", "short rest (1 hour) / long rest (8 hours, once a day); wandering monsters may interrupt"],
  ["i", "inventory and equipment (item sigils)"], ["b", "spellbook"], ["c or C", "character sheet"], ["g", "talk to the game master: ask, /commands (try /help), Tab to act"], ["L", "level-up choices (subclass, ability scores) when waiting"],
  ["S", "save"], ["q or Esc", "save and return to the title"],
];
const COMBAT: [string, string][] = [
  ["arrows, 1-9", "step one square, or attack the monster there"], ["a", "Attack (pick weapon, then target with up/down or Tab)"],
  ["c", "Cast a spell (targets, or aim an area with the cursor; [ ] picks the slot level)"], ["m", "Move with a cursor over the reachable squares"],
  ["d / D / x", "Dodge / Dash / Disengage"], ["f", "class features: Rage, Second Wind, Action Surge, Ki, Smite, Lay on Hands, Breath Weapon..."], ["h", "Help an adjacent ally"], ["H", "Hide"], ["p", "drink or give a healing potion"],
  ["s", "stand up from prone"], ["l", "light or snuff your light"], ["e", "end your turn"],
];
const DICE: [string, string][] = [["space", "skip the current roll"], ["Esc / Enter", "skip all queued rolls"]];

export function HelpScreen(props: { onClose: () => void }): ReactNode {
  const { glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  useKeys((input, key) => { if (key.escape || key.return || input === "?" || input === "q") props.onClose(); });
  const block = (title: string, rows: [string, string][]): ReactNode => (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color="cyanBright">{title}</Text>
      {rows.map(([k, d]) => <Text key={k} wrap="truncate"><Text color="yellow">{k.padEnd(13)}</Text><Text>{d}</Text></Text>)}
    </Box>
  );
  return (
    <Frame title="Help" g={g} width={width} height={height} footer={[["Esc", "back"]]}>
      {block("Exploring", EXPLORE)}
      {block("Combat (on your turn)", COMBAT)}
      {height > 34 ? block("Dice", DICE) : null}
      <Text color="gray" wrap="wrap">Light matters: without a light or darkvision you see almost nothing, and monsters in darkness are hard to hit. Doors block sight. Difficult terrain costs double movement. Permadeath: when your hero dies the save is deleted.</Text>
    </Frame>
  );
}
