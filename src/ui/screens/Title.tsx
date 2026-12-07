/** Title screen: new game, continue, legacy hall, settings, help, quit. A small sigil-like banner, sized to the terminal. */
import { Box, Text } from "ink";
import { type ReactNode, useState } from "react";
import { useKeys, Frame, type ListItem, SelectList, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";

export type TitleChoice = "new" | "continue" | "legacy" | "settings" | "help" | "quit";

const BANNER = [
  "  ____                                      ",
  " |  _ \\ _   _ _ __   __ _  ___  ___  _ __  ",
  " | | | | | | | '_ \\ / _` |/ _ \\/ _ \\| '_ \\ ",
  " | |_| | |_| | | | | (_| |  __/ (_) | | | |",
  " |____/ \\__,_|_| |_|\\__, |\\___|\\___/|_| |_|",
  "                    |___/                  ",
];

export function Title(props: { hasSave: boolean; saveLabel?: string; notice?: string; onChoose: (c: TitleChoice) => void }): ReactNode {
  const { glyphs: g, narrator, warnings, data } = useSvc();
  const { width, height } = useScreenSize();
  const items: { id: TitleChoice; item: ListItem }[] = [
    ...(props.hasSave ? [{ id: "continue" as const, item: { label: "Continue", hint: props.saveLabel ?? "" } }] : []),
    { id: "new", item: { label: "New game", hint: props.hasSave ? "abandons the saved run" : "" } },
    { id: "legacy", item: { label: "Hall of legacies", hint: "heroes who came before" } },
    { id: "settings", item: { label: "Settings", hint: "game master, dice" } },
    { id: "help", item: { label: "How to play" } },
    { id: "quit", item: { label: "Quit" } },
  ];
  const [idx, setIdx] = useState(0);
  useKeys((input, key) => {
    const ni = listKey(input, key, idx, items.length);
    if (ni !== null) { setIdx(ni); return; }
    if (key.return) { const c = items[idx]; if (c) props.onChoose(c.id); return; }
    if (input === "q" || key.escape) props.onChoose("quit");
  });
  const showBanner = width >= 50 && height >= 22;
  const counts = `${data.monsters.list().length} monsters, ${data.spells.list().length} spells, ${data.items.list().length} items from the books`;
  return (
    <Frame title="Dungeon" g={g} width={width} height={height} color="yellow" footer={[["up/down", "choose"], ["Enter", "select"], ["q", "quit"]]}>
      <Box flexDirection="column" alignItems="center" flexGrow={1}>
        {showBanner ? BANNER.map((l, i) => <Text key={`${i}`} color="redBright" bold>{l}</Text>) : <Text color="redBright" bold>DUNGEON</Text>}
        <Text color="gray">A fifth-edition open world. Death is permanent.</Text>
        <Box marginTop={1} width={Math.min(60, width - 6)}>
          <SelectList items={items.map((x) => x.item)} index={idx} height={items.length} width={Math.min(60, width - 6)} g={g} />
        </Box>
        <Box marginTop={1} flexDirection="column" alignItems="center">
          <Text color="gray">{`Game master: ${narrator.label}`}</Text>
          <Text color="gray">{counts}</Text>
          {props.notice ? <Text color="red" wrap="truncate">{props.notice}</Text> : null}
          {warnings.map((w, i) => <Text key={`${i}`} color="yellow" wrap="truncate">{w}</Text>)}
        </Box>
      </Box>
    </Frame>
  );
}
