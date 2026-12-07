/**
 * Small building blocks shared by the screens: a bordered panel with a title, a scrolling selection list, a single-line text
 * input (optionally masked, for API keys), key hints and a spinner. Lists are controlled: screens own the index and the keys.
 */
import { Box, Text, useAnimation, useInput, useWindowSize, type Key } from "ink";
import { createContext, type ReactNode, useContext, useState } from "react";
import { normalizeKey } from "./keys.js";
import { iconSegments, type PixelBuf } from "./pixel.js";
import { type BorderName, type Color, type Glyphs, clip } from "./theme.js";

/** True while the terminal is too small to draw: screens stay mounted (keeping their state) but ignore keys. */
export const SuspendContext = createContext(false);

/**
 * useInput that also goes quiet while the app is suspended. Every screen reads keys through this.
 * Z arrives as Enter and X as Escape (see normalizeKey) unless `raw` is set; free-text fields MUST pass `raw: true` so z and x type.
 * Pre: called from a component. Post: `handler` gets the normalized key while active and not suspended. Throws: never.
 */
export function useKeys(handler: (input: string, key: Key) => void, opts: { isActive?: boolean; raw?: boolean } = {}): void {
  const suspended = useContext(SuspendContext);
  const raw = opts.raw ?? false;
  useInput((input, key) => {
    if (raw) { handler(input, key); return; }
    const n = normalizeKey(input, key);
    handler(n.input, n.key);
  }, { isActive: (opts.isActive ?? true) && !suspended });
}

const TOPS: Record<BorderName, { l: string; h: string; r: string }> = {
  round: { l: "╭", h: "─", r: "╮" }, single: { l: "┌", h: "─", r: "┐" }, double: { l: "╔", h: "═", r: "╗" }, bold: { l: "┏", h: "━", r: "┓" }, classic: { l: "+", h: "-", r: "+" },
};

/**
 * A bordered box whose title sits in the top border. Ink draws borders over children, so the top edge is drawn here as a
 * line of text (corner, title, a run of edge characters truncated to fit, corner) and the box below has no top border.
 */
function TitledBox(props: { title?: string; border: BorderName; color: Color; titleColor: Color; width?: number | string; height?: number; flexGrow?: number; paddingX?: number; children?: ReactNode }): ReactNode {
  const { title, border, color, titleColor, width, height, flexGrow, paddingX, children } = props;
  const t = TOPS[border];
  return (
    <Box flexDirection="column" {...(width !== undefined ? { width } : {})} {...(height !== undefined ? { height } : {})} {...(flexGrow !== undefined ? { flexGrow } : {})} flexShrink={0}>
      <Box flexDirection="row" height={1} flexShrink={0}>
        <Box flexShrink={0}><Text color={color}>{`${t.l}${t.h}`}</Text></Box>
        {title ? <Box flexShrink={1} overflow="hidden"><Text color={titleColor} bold wrap="truncate">{` ${title} `}</Text></Box> : null}
        <Box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden" height={1}><Text color={color} wrap="wrap">{t.h.repeat(400)}</Text></Box>
        <Box flexShrink={0}><Text color={color}>{t.r}</Text></Box>
      </Box>
      <Box flexDirection="column" flexGrow={1} borderStyle={border} borderTop={false} borderColor={color} overflow="hidden" {...(paddingX !== undefined ? { paddingX } : {})}>
        {children}
      </Box>
    </Box>
  );
}

export function Panel(props: { title?: string; g: Glyphs; width?: number | string; height?: number; color?: Color; children?: ReactNode; flexGrow?: number; heavy?: boolean }): ReactNode {
  const { title, g, width, height, color, children, flexGrow, heavy } = props;
  return (
    <TitledBox border={heavy ? g.heavyBorder : g.border} color={color ?? "gray"} titleColor={color ?? "white"} {...(title !== undefined ? { title } : {})} {...(width !== undefined ? { width } : {})} {...(height !== undefined ? { height } : {})} {...(flexGrow !== undefined ? { flexGrow } : {})}>
      {children}
    </TitledBox>
  );
}

export interface ListItem { label: string; hint?: string; disabled?: boolean; color?: Color; marked?: boolean }

/** Scroll window around `index` showing `height` rows; the selected row is inverse. */
export function SelectList(props: { items: readonly ListItem[]; index: number; height: number; width: number; g: Glyphs; active?: boolean }): ReactNode {
  const { items, index, height, width, g, active = true } = props;
  const h = Math.max(1, height);
  const start = Math.max(0, Math.min(index - Math.floor(h / 2), items.length - h));
  const rows = items.slice(start, start + h);
  return (
    <Box flexDirection="column">
      {items.length === 0 ? <Text color="gray">(nothing here)</Text> : null}
      {rows.map((it, i) => {
        const sel = start + i === index;
        const mark = it.marked ? "●" : " ";
        const pre = `${sel ? g.pointer : " "}${mark}`;
        const hint = it.hint ? ` ${it.hint}` : "";
        const labelW = Math.max(1, width - pre.length - hint.length);
        return (
          <Text key={`${start + i}`} wrap="truncate" {...(sel && active ? { inverse: true } : {})} color={it.disabled ? "gray" : (it.color ?? "white")}>
            {pre}{clip(it.label, labelW, g).padEnd(labelW)}<Text color="gray">{hint}</Text>
          </Text>
        );
      })}
      {start > 0 || start + h < items.length ? <Text color="gray">{`${index + 1}/${items.length}`}</Text> : null}
    </Box>
  );
}

/** Up/down/page/home/end handling for a list of `len` items. Returns the new index, or null when the key is not a list key. */
export function listKey(input: string, key: Key, index: number, len: number, page = 10): number | null {
  if (len <= 0) return null;
  if (key.upArrow || input === "k") return (index - 1 + len) % len;
  if (key.downArrow || input === "j") return (index + 1) % len;
  if (key.pageUp) return Math.max(0, index - page);
  if (key.pageDown) return Math.min(len - 1, index + page);
  if (key.home) return 0;
  if (key.end) return len - 1;
  return null;
}

/** Single-line input. Printable keys append, Backspace deletes, Enter submits, Esc cancels. `mask` hides the text (API keys). */
export function TextInput(props: { value: string; onChange: (v: string) => void; onSubmit: (v: string) => void; onCancel?: () => void; mask?: boolean; active?: boolean; placeholder?: string; maxLength?: number; width?: number }): ReactNode {
  const { value, onChange, onSubmit, onCancel, mask, active = true, placeholder, maxLength = 200, width = 40 } = props;
  useKeys((input, key) => {
    if (key.return) { onSubmit(value); return; }
    if (key.escape) { onCancel?.(); return; }
    if (key.backspace || key.delete) { onChange(value.slice(0, -1)); return; }
    if (key.ctrl || key.meta || key.tab || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) return;
    const clean = input.replace(/[\u0000-\u001f\u007f]/g, "");
    if (clean) onChange((value + clean).slice(0, maxLength));
  }, { isActive: active, raw: true });
  const shown = mask ? "*".repeat(value.length) : value;
  const visible = shown.length > width - 1 ? shown.slice(shown.length - width + 1) : shown;
  return (
    <Text>
      {visible ? <Text>{visible}</Text> : <Text color="gray">{placeholder ?? ""}</Text>}
      {active ? <Text inverse> </Text> : null}
    </Text>
  );
}

/** "[k] label" pairs on one line, wrapped by Ink if too long. */
export function Keys(props: { pairs: readonly (readonly [string, string])[] }): ReactNode {
  return (
    <Text wrap="wrap">
      {props.pairs.map(([k, l], i) => (
        <Text key={`${i}`}><Text color="yellow">{k}</Text><Text color="gray">{` ${l}${i < props.pairs.length - 1 ? "  " : ""}`}</Text></Text>
      ))}
    </Text>
  );
}

export function Spinner(props: { g: Glyphs; label: string }): ReactNode {
  const { frame } = useAnimation({ interval: 90 });
  const f = props.g.spinner[frame % props.g.spinner.length] ?? "*";
  return <Text color="magenta">{`${f} ${props.label}`}</Text>;
}

/** A local cursor index that resets when the list length changes below it. */
export function useIndex(len: number): [number, (i: number) => void] {
  const [i, set] = useState(0);
  const clamped = len <= 0 ? 0 : Math.min(i, len - 1);
  return [clamped, set];
}

/** A full-terminal bordered frame with a title and a key-hint footer. */
export function Frame(props: { title: string; g: Glyphs; footer?: readonly (readonly [string, string])[]; color?: Color; children?: ReactNode; width: number; height: number }): ReactNode {
  const { title, g, footer, color, children, width, height } = props;
  return (
    <TitledBox title={title} border={g.heavyBorder} color={color ?? "yellow"} titleColor={color ?? "yellow"} width={width} height={height} paddingX={1}>
      <Box flexDirection="column" flexGrow={1} overflow="hidden">{children}</Box>
      {footer ? <Keys pairs={footer} /> : null}
    </TitledBox>
  );
}

/** Terminal size minus one row (Ink redraws the whole screen, flickering, when output fills every row). */
export function useScreenSize(): { width: number; height: number } {
  const { columns, rows } = useWindowSize();
  return { width: Math.max(20, columns), height: Math.max(8, rows - 1) };
}

/** A small pixel picture (item icon, logo) drawn through the half-block pipeline. */
export function PixelIcon(props: { buf: PixelBuf; width?: number }): ReactNode {
  const rows = iconSegments(props.buf);
  return (
    <Box flexDirection="column" {...(props.width !== undefined ? { width: props.width } : {})}>
      {rows.map((row, y) => (
        <Text key={`${y}`} wrap="truncate">
          {row.map((s, i) => (
            <Text key={`${i}`} color={s.color} {...(s.bg ? { backgroundColor: s.bg } : {})}>{s.text}</Text>
          ))}
        </Text>
      ))}
    </Box>
  );
}
