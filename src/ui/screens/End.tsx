/** After a fight (the spoils) and at the end of a run (death or victory): what happened, in full, before moving on. */
import { Box, Text } from "ink";
import type { ReactNode } from "react";
import { formatCopper } from "../../engine/tables.js";
import type { CombatReport } from "../../game/battle.js";
import { type GameState, pc } from "../../game/state.js";
import { useKeys, Frame, Spinner, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import { clock, wrap } from "../theme.js";
import type { GameApi } from "./Game.js";

export function ReportScreen(props: { report: CombatReport; gs: GameState; onClose: () => void }): ReactNode {
  const { report: r, onClose } = props;
  const { glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  useKeys((input, key) => { if (key.return || key.escape || input === " ") onClose(); });
  const loot = [r.lootCp ? formatCopper(r.lootCp) : "", ...r.lootItems].filter(Boolean);
  return (
    <Frame title="Victory" g={g} width={width} height={height} color="green" footer={[["Enter", "continue"]]}>
      <Text color="greenBright" bold>{`The ${r.foes.join(", ")} ${r.foes.length > 1 ? "are" : "is"} defeated.`}</Text>
      {r.bossSlain ? <Text color="magentaBright" bold>The master of this dungeon has fallen!</Text> : null}
      <Text>{`Experience: ${r.xpEach} XP each`}</Text>
      <Text color="yellow">{`Loot: ${loot.length ? loot.join(", ") : "nothing of value"}`}</Text>
      {r.fallen.length ? <Text color="red">{`Fallen (gone for good): ${r.fallen.join(", ")}`}</Text> : null}
      {r.levels.map((l) => (
        <Box key={l.name} flexDirection="column" marginTop={1}>
          <Text color="cyanBright" bold>{`${l.name} reaches level ${l.level}! (+${l.hp} HP)`}</Text>
          {l.features.length ? <Text color="gray" wrap="wrap">{`New: ${l.features.join(", ")}`}</Text> : null}
          {l.asi ? <Text color="yellow">Ability Score Improvement earned.</Text> : null}
        </Box>
      ))}
    </Frame>
  );
}

export function EndScreen(props: { api: GameApi; onExit: () => void }): ReactNode {
  const { api, onExit } = props;
  const { gs } = api;
  const { glyphs: g } = useSvc();
  const { width, height } = useScreenSize();
  useKeys((_input, key) => { if (key.return || key.escape) onExit(); });
  const hero = pc(gs);
  const won = gs.phase === "won";
  const eulogy = gs.messages.filter((m) => m.kind === "gm").slice(-1)[0]?.text ?? "";
  const eulogyLines = api.gmPending ? [] : wrap(eulogy, width - 6).slice(0, 6);
  // Inner rows (border and key line off) minus every fixed line, so the deeds list never squeezes the rest together.
  const fixed = 1 + (won ? 0 : 1) + 1 + 2 + 1 + Math.max(1, eulogyLines.length) + 1;
  const deedRows = Math.max(1, height - 3 - fixed);
  return (
    <Frame title={won ? "Victory" : "You have died"} g={g} width={width} height={height} color={won ? "greenBright" : "red"} footer={[["Enter", "return to the title"]]}>
      <Text color={won ? "greenBright" : "redBright"} bold wrap="truncate">{won ? `${hero.name} has ended the threat and slain ${gs.bossName}${gs.story ? `: ${gs.story.title}` : ""}.` : `${hero.name} is dead.`}</Text>
      {!won ? <Text color="red" wrap="truncate">{`Cause: ${gs.deathCause ?? "unknown"}`}</Text> : null}
      <Text wrap="truncate">{`Level ${hero.level} ${hero.raceName} ${hero.className}. ${gs.depth === 0 ? "On the surface" : `${gs.site ?? "Dungeon"}, floor ${gs.depth} of ${gs.finalDepth}`}, ${clock(gs.seconds)}. ${gs.kills} foes slain.`}</Text>
      <Box flexDirection="column" marginTop={1} flexShrink={0}>
        <Text bold>Deeds</Text>
        {(gs.deeds.length ? gs.deeds : ["none recorded"]).slice(-deedRows).map((d, i) => <Text key={`${i}`} color="gray" wrap="truncate">{`${g.bullet} ${d}`}</Text>)}
      </Box>
      <Box flexDirection="column" marginTop={1} flexShrink={0}>
        {api.gmPending ? <Spinner g={g} label="The GM speaks..." /> : eulogyLines.map((l, i) => <Text key={`${i}`} color="magentaBright" wrap="truncate">{l}</Text>)}
      </Box>
      <Text color="gray" wrap="truncate">{won ? "Your victory is written into the Legacy Hall." : "Permadeath: the save is gone. Your legacy is written into the Legacy Hall."}</Text>
    </Frame>
  );
}
