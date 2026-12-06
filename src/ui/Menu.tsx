/**
 * Keyboard menu: the one list widget every screen uses.
 *
 * One job: show items, keep exactly one focused (distinct marker + bold, not colour alone), and report Enter / number-key
 * selection and Esc. Disabled items stay focusable so their reason is readable, but cannot be chosen.
 */
import React, { useEffect, useState } from "react";
import { Box, Text, useInput } from "ink";
import type { Look } from "./theme.js";

export interface MenuItem<T> {
  readonly label: string;
  readonly value: T;
  /** Short right-hand note (cost, range, ...). */
  readonly hint?: string;
  /** When set the item cannot be chosen; the text says why. */
  readonly disabled?: string;
}

export interface MenuProps<T> {
  readonly items: readonly MenuItem<T>[];
  readonly look: Look;
  readonly onSelect: (value: T) => void;
  readonly onCancel?: () => void;
  readonly title?: string;
  /** Only the top screen listens for keys. */
  readonly active?: boolean;
  /** Index focused first (clamped). */
  readonly initial?: number;
  /** Called when the focused item changes (for previews). */
  readonly onFocus?: (value: T) => void;
  /** Maximum rows shown; the list scrolls to keep the focus visible. */
  readonly maxRows?: number;
}

/** Next focus index with wrap-around. Pre: count >= 1. */
export function moveFocus(index: number, delta: number, count: number): number {
  if (count < 1) throw new RangeError("moveFocus needs at least one item");
  return (((index + delta) % count) + count) % count;
}

/** First visible row so that `focus` stays on screen in a window of `rows`. Pre: rows >= 1. */
export function windowStart(focus: number, rows: number, count: number): number {
  const start = Math.max(0, Math.min(focus - Math.floor(rows / 2), count - rows));
  return Math.max(0, start);
}

export function Menu<T>({ items, look, onSelect, onCancel, title, active = true, initial = 0, onFocus, maxRows = 12 }: MenuProps<T>): React.ReactElement {
  const [focus, setFocus] = useState(() => Math.max(0, Math.min(initial, items.length - 1)));
  const clamped = Math.min(focus, Math.max(0, items.length - 1));
  useEffect(() => {
    const item = items[clamped];
    if (item) onFocus?.(item.value);
    // Only the focus index matters for the preview; `items` identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clamped]);

  useInput((input, key) => {
    if (items.length === 0) { if (key.escape) onCancel?.(); return; }
    if (key.upArrow || input === "k") setFocus(moveFocus(clamped, -1, items.length));
    else if (key.downArrow || input === "j") setFocus(moveFocus(clamped, 1, items.length));
    else if (key.return || input === " ") {
      const item = items[clamped];
      if (item && !item.disabled) onSelect(item.value);
    } else if (key.escape) onCancel?.();
    else if (/^[1-9]$/.test(input)) {
      const idx = Number(input) - 1;
      const item = items[idx];
      if (item) { setFocus(idx); if (!item.disabled) onSelect(item.value); }
    }
  }, { isActive: active });

  const rows = Math.min(maxRows, items.length);
  const start = windowStart(clamped, rows, items.length);
  const shown = items.slice(start, start + rows);
  const pointer = look.ascii ? ">" : "▶";
  const reason = items[clamped]?.disabled;
  return (
    <Box flexDirection="column">
      {title ? <Text bold>{title}</Text> : null}
      {start > 0 ? <Text dimColor>  {look.ascii ? "^" : "↑"} more</Text> : null}
      {shown.map((item, i) => {
        const index = start + i;
        const focused = index === clamped;
        return (
          <Text key={index} bold={focused} dimColor={Boolean(item.disabled) && !focused}>
            {focused ? pointer : " "} {index < 9 ? `${index + 1}. ` : "   "}{item.label}{item.hint ? `  (${item.hint})` : ""}{item.disabled ? "  [unavailable]" : ""}
          </Text>
        );
      })}
      {start + rows < items.length ? <Text dimColor>  {look.ascii ? "v" : "↓"} more</Text> : null}
      {reason ? <Text color={look.mono ? undefined : "yellow"}>{reason}</Text> : null}
    </Box>
  );
}
