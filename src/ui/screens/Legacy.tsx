/** Hall of legacies: every hero who died (or won) in earlier runs, newest first, as remembered by the memory store. */
import { Text } from "ink";
import { type ReactNode, useMemo, useState } from "react";
import { listLegacies } from "../../memory/index.js";
import { useKeys, Frame, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { wrap } from "../theme.js";

export function Legacy(props: { onClose: () => void }): ReactNode {
  const { store, glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  const records = useMemo(() => (store ? [...listLegacies(store)].reverse() : []), [store]);
  const lines = useMemo(() => records.flatMap((r) => [{ text: r.subject, color: "cyanBright" as const }, ...wrap(r.text, width - 6).map((t) => ({ text: t, color: "white" as const })), { text: "", color: "white" as const }]), [records, width]);
  const [top, setTop] = useState(0);
  const view = Math.max(1, height - 5);
  useKeys((input, key) => {
    if (key.escape || key.return || input === "q") { props.onClose(); return; }
    const ni = listKey(input, key, top, Math.max(1, lines.length - view + 1));
    if (ni !== null) setTop(ni);
  });
  return (
    <Frame title={`Hall of legacies (${records.length})`} g={g} width={width} height={height} color="magentaBright" footer={[["up/down", "scroll"], ["Esc", "back"]]}>
      {!store ? <Text color="yellow">The memory store could not be opened, so no legacies can be shown.</Text> : null}
      {store && records.length === 0 ? <Text color="gray">No hero has fallen yet. Yours may be the first name written here.</Text> : null}
      {lines.slice(top, top + view).map((l, i) => <Text key={`${top + i}`} color={l.color} wrap="truncate">{l.text}</Text>)}
    </Frame>
  );
}
