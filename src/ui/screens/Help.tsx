/** Every key, in one place. */
import { Box, Text } from "ink";
import type { ReactNode } from "react";
import { useKeys, Frame, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";

const EXPLORE: [string, string][] = [
  ["WASD, arrows", "step one square (also 1-9 numpad compass; Home/PgUp/End/PgDn are diagonals); only very local movement is on keys"],
  ["Enter / Z", "open the GM chat: attacks, spells, resting, searching, travel, everything else is said to the GM"],
  ["g or t", "also open the GM chat"], ["/", "open the command line"], ["X / Esc", "go back (from the map: save and return to the title)"],
  ["i", "inventory and equipment (item sigils)"], ["b", "spellbook"], ["C", "character sheet"], ["L", "level-up choices (subclass, ability scores) when waiting"],
  ["+ / -", "zoom the map closer / wider (default is wide so a lot is in view)"], ["S", "save"], ["q", "save and return to the title"], ["?", "this help"],
];
const COMBAT: [string, string][] = [
  ["WASD, arrows", "step one square on your turn (walking into a monster does not attack)"],
  ["Enter / Z", "talk to the GM; the fight runs on while you type"],
  ["Say", "\"I attack the goblin with my sword\", \"I cast Magic Missile at the goblin\", \"I move 20 feet right\", \"I dodge\", \"end my turn\""],
];
const GM: [string, string][] = [
  ["Act (default)", "\"I search the room\", \"walk to the tavern\", \"go to the stairs\", \"I rest for the night\", \"I light a torch\""],
  ["Tab", "switch between acting and asking the GM a question"], ["/command", "instant book lookups (/spell, /monster, /me...) with no AI; press / on any screen to open the command line"], ["/help", "lists every command (only works in the GM chat)"],
  ["Esc", "leave the chat (z and x type letters in the text field)"],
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
      {height > 30 ? block("Talking to the GM", GM) : null}
      {height > 34 ? block("Dice", DICE) : null}
      <Text color="gray" wrap="wrap">Light matters: without a light or darkvision you see almost nothing, and monsters in darkness are hard to hit. Doors block sight. Difficult terrain costs double movement. Permadeath: when your hero dies the save is deleted.</Text>
    </Frame>
  );
}
