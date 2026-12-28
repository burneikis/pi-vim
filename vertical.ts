/**
 * Vertical movement: `j`/`k` by whole lines, `gj`/`gk` by screen rows.
 *
 * Like Vim, a run of vertical motions remembers the column it started from
 * ("curswant"), so passing over a shorter line does not lose it, and `$` makes
 * the run stick to the line ends. Columns are display columns, so wide
 * characters line up the way they look on screen.
 */

import { visibleWidth } from "@mariozechner/pi-tui";
import type { MotionFn, Position } from "./motions.js";
import { clearPendingCommand, resetOperatorState, type VimState } from "./state.js";

/** A row on screen: the part of `line` that starts at `startCol`. */
export interface ScreenRow {
  line: number;
  startCol: number;
}

export interface VerticalMoveContext {
  state: VimState;
  getText: () => string;
  getCursor: () => Position;
  moveCursorTo: (line: number, col: number) => void;
  /** Rows as the editor currently wraps them, top to bottom. */
  getScreenRows: () => ScreenRow[];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** The base editor treats these as one unit, so the cursor must not land inside. */
const PASTE_MARKER = /(\[paste #\d+(?: (?:\+\d+ lines|\d+ chars))?\])/;

/**
 * Column in `text` of the character shown at `displayCol`. Beyond the end that
 * is the last character, or the position after it with `pastEnd`.
 */
function colAtDisplayCol(text: string, displayCol: number, pastEnd: boolean): number {
  let col = 0;
  let width = 0;
  let last = 0;
  for (const part of text.split(PASTE_MARKER)) {
    const units = PASTE_MARKER.test(part)
      ? [part]
      : Array.from(graphemes.segment(part), s => s.segment);
    for (const unit of units) {
      last = col;
      width += visibleWidth(unit);
      if (width > displayCol) return col;
      col += unit.length;
    }
  }
  return pastEnd ? col : last;
}

/**
 * Move `delta` rows (negative is up), stopping at the first or last row.
 * Returns false, leaving the cursor alone, if there is no row to move to.
 */
function moveByRows(ctx: VerticalMoveContext, rows: ScreenRow[], delta: number): boolean {
  const { state } = ctx;
  const lines = ctx.getText().split("\n");
  const cursor = ctx.getCursor();

  let current = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.line === cursor.line && row.startCol <= cursor.col) current = i;
  }
  const target = Math.max(0, Math.min(current + delta, rows.length - 1));

  // The remembered column only holds while the cursor is where the last
  // vertical motion left it; a paste or the app may have moved it since.
  const kept = state.desiredColumn;
  const wanted = kept && kept.line === cursor.line && kept.col === cursor.col
    ? kept.column
    : visibleWidth((lines[cursor.line] || "").slice(0, cursor.col));

  if (target === current) {
    clearPendingCommand(state);
    return false;
  }

  const widthBefore = (row: ScreenRow) =>
    visibleWidth((lines[row.line] || "").slice(0, row.startCol));
  const from = rows[current]!;
  const to = rows[target]!;
  const next = rows[target + 1];
  const endsLine = next?.line !== to.line;
  const rowText = (lines[to.line] || "").slice(to.startCol, endsLine ? undefined : next.startCol);
  const wantedInRow = wanted - widthBefore(from);
  // In visual mode Vim lets the cursor go one past the end, onto the line break.
  const pastEnd = endsLine && (state.mode === "visual" || state.mode === "visual-line");
  const col = to.startCol + colAtDisplayCol(rowText, wantedInRow, pastEnd);

  ctx.moveCursorTo(to.line, col);
  resetOperatorState(state);
  state.desiredColumn = { column: wantedInRow + widthBefore(to), line: to.line, col };
  return true;
}

/** `j` (delta > 0) and `k` (delta < 0): move by whole lines, however they wrap. */
export function moveByLines(ctx: VerticalMoveContext, delta: number): boolean {
  const rows = ctx.getText().split("\n").map((_, line) => ({ line, startCol: 0 }));
  return moveByRows(ctx, rows, delta);
}

/** `gj` (delta > 0) and `gk` (delta < 0): move by rows as wrapped on screen. */
export function moveByScreenRows(ctx: VerticalMoveContext, delta: number): boolean {
  return moveByRows(ctx, ctx.getScreenRows(), delta);
}

/** `h` and `l`. At the edge of a line they fail, and Vim keeps the column. */
export function moveByChars(ctx: VerticalMoveContext, motion: MotionFn, count: number): void {
  const cursor = ctx.getCursor();
  const { position } = motion(ctx.getText().split("\n"), cursor, count);
  if (position.col === cursor.col) {
    clearPendingCommand(ctx.state);
    return;
  }
  ctx.moveCursorTo(position.line, position.col);
  resetOperatorState(ctx.state);
}

/** After `$`, `j` and `k` stay at the line ends. */
export function stickToLineEnd(ctx: VerticalMoveContext): void {
  ctx.state.desiredColumn = { column: Infinity, ...ctx.getCursor() };
}
