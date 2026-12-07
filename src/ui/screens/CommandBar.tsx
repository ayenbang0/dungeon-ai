/**
 * The anywhere command line: a `/command` prompt reachable from every in-game screen (map, items, spells, sheet, level-up...).
 * One job: run one slash command at a time against the game and show the reply, leaving the underlying screen untouched.
 * `/help` is the one command that lives in the GM chat: typing it here hands over to the chat (see `onHelp`).
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import { type GameState, say } from "../../game/state.js";
import { runDmCommand } from "../../gm/dmCommands.js";
import type { GameData } from "../../engine/data.js";
import { Frame, TextInput, useScreenSize } from "../components.js";
import { type Glyphs, wrap } from "../theme.js";

/** True when `text` is the /help command (alone, no arguments needed). */
export const isHelpCommand = (text: string): boolean => /^\/\s*help\b/i.test(text.trim());

export interface CommandBarProps {
  data: GameData;
  gs: GameState;
  g: Glyphs;
  /** Called after a command that changed the run (queues dice, checks death, redraws). */
  flush: () => void;
  /** Esc or an empty line. */
  onClose: () => void;
  /** `/help` was typed: close the bar and open the GM chat, which answers it there. */
  onHelp: () => void;
}

export function CommandBar(props: CommandBarProps): ReactNode {
  const { data, gs, g, flush, onClose, onHelp } = props;
  const { width, height } = useScreenSize();
  const [value, setValue] = useState("/");
  const [shown, setShown] = useState<{ command: string; lines: string[] }[]>([]);
  const room = Math.max(3, height - 7);
  const out: { text: string; cmd: boolean }[] = [];
  for (const e of shown) {
    out.push({ text: `> ${e.command}`, cmd: true });
    for (const l of e.lines) for (const w of wrap(l, width - 6)) out.push({ text: w, cmd: false });
  }
  const submit = (v: string): void => {
    const text = v.trim();
    if (text === "" || text === "/") { onClose(); return; }
    if (!text.startsWith("/")) {
      setShown((s) => [...s, { command: text, lines: ["Only /commands work here. Press Esc, then Enter to talk to the GM."] }]);
      setValue("/");
      return;
    }
    if (isHelpCommand(text)) { onHelp(); return; }
    const reply = runDmCommand(data, gs, text);
    const lines = reply?.lines ?? ["Unknown command. Try /help (in the GM chat)."];
    say(gs, `> ${text}`, "gm");
    for (const l of lines) say(gs, l, "gm");
    if (reply?.mutated) flush();
    setShown((s) => [...s, { command: text, lines }]);
    setValue("/");
  };
  return (
    <Frame title="Command" g={g} width={width} height={height} color="cyan" footer={[["Enter", "run"], ["Esc", "back"], ["/help", "opens the GM chat"]]}>
      <Box flexDirection="column" height={room} overflow="hidden">
        {out.length === 0 ? <Text color="gray">Type a command: /me /inventory /spells /spell fireball /monster goblin /roll 1d20 ... (/help lists them in the GM chat)</Text> : null}
        {out.slice(-room).map((l, i) => <Text key={`${i}`} color={l.cmd ? "yellow" : "white"} wrap="truncate">{l.text}</Text>)}
      </Box>
      <Text><Text color="cyanBright">{"Cmd: "}</Text><TextInput value={value} onChange={setValue} width={width - 12} onCancel={onClose} onSubmit={submit} /></Text>
    </Frame>
  );
}
