/** Ask the game master anything: rules, monsters, lore, what you remember. Answers come from the books (and memory). */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import { say } from "../../game/state.js";
import { Frame, Spinner, TextInput, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

export function GmChat(props: { api: GameApi }): ReactNode {
  const { api } = props;
  const svc = useSvc();
  const g = svc.glyphs;
  const { width, height } = useScreenSize();
  const [q, setQ] = useState("");
  const lines: { text: string; you: boolean }[] = [];
  for (const m of api.gs.messages.filter((x) => x.kind === "gm").slice(-20)) {
    const you = m.text.startsWith("> ");
    for (const l of wrap(m.text, width - 6)) lines.push({ text: l, you });
    lines.push({ text: "", you });
  }
  const room = Math.max(3, height - 8);
  return (
    <Frame title={`Game master: ${svc.narrator.label}`} g={g} width={width} height={height} color="magenta" footer={[["Enter", "ask"], ["Esc", "back"]]}>
      <Box flexDirection="column" height={room} overflow="hidden">
        {lines.slice(-room).map((l, i) => <Text key={`${i}`} color={l.you ? "yellow" : "magentaBright"} wrap="truncate">{l.text}</Text>)}
      </Box>
      {api.gmPending ? <Spinner g={g} label="The GM is thinking..." /> : <Text> </Text>}
      {api.gmError ? <Text color="yellow" wrap="truncate">{`GM offline: ${api.gmError}`}</Text> : null}
      <Text><Text color="yellow">{"Ask: "}</Text><TextInput value={q} onChange={setQ} width={width - 12} placeholder="e.g. what is a gelatinous cube?" onCancel={api.close} onSubmit={(v) => {
        const question = v.trim();
        if (!question) return;
        say(api.gs, `> ${question}`, "gm");
        api.narrate({ kind: "ask", question });
        setQ("");
        api.flush();
      }} /></Text>
    </Frame>
  );
}
