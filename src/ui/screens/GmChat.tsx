/**
 * Talk to the game master. Three kinds of input share one line:
 * - `/command` (see /help): instant answers from the book catalogs and your character sheet, no AI involved.
 * - Ask mode (default): a question the GM answers from the books and memory.
 * - Act mode (Tab): anything your hero says or does, such as speaking to someone or using a spell in an unusual way. The GM adjudicates it.
 */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import { say } from "../../game/state.js";
import { runDmCommand } from "../../gm/dmCommands.js";
import { Frame, Spinner, TextInput, useKeys, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

export function GmChat(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const svc = useSvc();
  const g = svc.glyphs;
  const { width, height } = useScreenSize();
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"ask" | "act">("ask");
  useKeys((_input, key) => { if (key.tab) setMode((m) => (m === "ask" ? "act" : "ask")); });
  const lines: { text: string; you: boolean }[] = [];
  for (const m of api.gs.messages.filter((x) => x.kind === "gm").slice(-80)) {
    const you = m.text.startsWith("> ");
    for (const l of wrap(m.text, width - 6)) lines.push({ text: l, you });
    lines.push({ text: "", you });
  }
  const room = Math.max(3, height - 8);
  return (
    <Frame title={`Game master: ${svc.narrator.label}`} g={g} width={width} height={height} color="magenta" footer={[["Enter", mode === "ask" ? "ask" : "do it"], ["Tab", mode === "ask" ? "switch to acting" : "switch to asking"], ["/help", "commands"], ["Esc", "back"]]}>
      <Box flexDirection="column" height={room} overflow="hidden">
        {lines.slice(-room).map((l, i) => <Text key={`${i}`} color={l.you ? "yellow" : "magentaBright"} wrap="truncate">{l.text}</Text>)}
      </Box>
      {api.gmPending ? <Spinner g={g} label="The GM is thinking..." /> : <Text> </Text>}
      {api.gmError ? <Text color="yellow" wrap="truncate">{`GM offline: ${api.gmError}`}</Text> : null}
      <Text><Text color={mode === "ask" ? "yellow" : "greenBright"}>{mode === "ask" ? "Ask: " : "Do:  "}</Text><TextInput value={q} onChange={setQ} width={width - 12}
        placeholder={mode === "ask" ? "e.g. what is a gelatinous cube?  or  /spell fireball" : "e.g. I cast Mage Hand to flick sand in the guard's eyes"} onCancel={api.close} onSubmit={(v) => {
        const text = v.trim();
        if (!text) return;
        say(api.gs, `> ${text}`, "gm");
        if (text.startsWith("/")) {
          const reply = runDmCommand(svc.data, api.gs, text);
          for (const l of reply?.lines ?? ["Unknown command. Try /help."]) say(api.gs, l, "gm");
        } else if (mode === "ask") api.narrate({ kind: "ask", question: text });
        else api.narrate({ kind: "act", text });
        setQ("");
        api.flush();
      }} /></Text>
    </Frame>
  );
}
