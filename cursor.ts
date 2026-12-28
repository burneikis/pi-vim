/**
 * Logical cursor positioning for the base editor.
 *
 * The base editor's arrow-key handling moves by *visual* (wrapped) rows, so
 * emulating vertical movement with arrow presses lands on the wrong logical
 * line whenever a line wraps (e.g. `G`, `gg`). Writing the editor state
 * directly is wrap-independent.
 */

import { charStart } from "./chars.js";
import { ESCAPE_SEQS } from "./keys.js";
import type { ScreenRow } from "./vertical.js";

export interface EditorLike {
  state: { lines: string[]; cursorLine: number; cursorCol: number };
  lastAction: unknown;
  preferredVisualCol?: number | null;
  setCursorCol?: (col: number) => void;
}

/**
 * Move the editor cursor to an absolute logical position, clamped to the
 * buffer. Column is allowed to be one past the last character (needed for
 * insert-mode positioning); normal-mode motions clamp themselves. It never
 * ends up inside a character that takes several units, like an emoji.
 */
export function moveEditorCursorTo(
  editor: EditorLike,
  targetLine: number,
  targetCol: number,
): void {
  const lines = editor.state.lines ?? [""];
  const line = Math.max(0, Math.min(targetLine, lines.length - 1));
  const col = charStart(lines[line] ?? "", Math.max(0, targetCol));
  editor.lastAction = null;
  editor.state.cursorLine = line;
  if (typeof editor.setCursorCol === "function") {
    editor.setCursorCol(col);
  } else {
    editor.state.cursorCol = col;
    editor.preferredVisualCol = null;
  }
}

interface VisualLine {
  logicalLine: number;
  startCol: number;
}

/** Parts of the base editor that know how the text wraps on screen. */
export interface WrappingEditorLike {
  lastWidth: number;
  /** Newer pi-tui versions. */
  getVisualLayout?: (width: number) => { rows: VisualLine[] };
  /** Older pi-tui versions. */
  buildVisualLineMap?: (width: number) => VisualLine[];
}

/** The rows the editor wrapped its text into when it last rendered. */
export function getScreenRows(editor: WrappingEditorLike): ScreenRow[] {
  const rows = editor.getVisualLayout
    ? editor.getVisualLayout(editor.lastWidth).rows
    : editor.buildVisualLineMap!(editor.lastWidth);
  return rows.map(row => ({ line: row.logicalLine, startCol: row.startCol }));
}

/**
 * Let the base editor recall an older (-1) or newer (1) prompt. It does that
 * for an arrow key on the first or last *visual* row, so go there first: `j`
 * and `k` move by whole lines and may start from any row of a wrapped one.
 *
 * Going back starts from an empty editor or, where pi supports it, from the
 * very start of a draft. Returns false if there was nothing to recall.
 */
export function browseHistory(
  editor: EditorLike & { historyIndex: number },
  direction: -1 | 1,
  handleInput: (data: string) => void,
): boolean {
  const { cursorLine, cursorCol } = editor.state;
  const before = editor.historyIndex;
  if (before === -1 && (direction === 1 || cursorCol > 0)) return false;

  const edge = direction === -1 ? 0 : Infinity;
  moveEditorCursorTo(editor, edge, edge);
  handleInput(direction === -1 ? ESCAPE_SEQS.up : ESCAPE_SEQS.down);
  if (editor.historyIndex !== before) return true;

  moveEditorCursorTo(editor, cursorLine, cursorCol);
  return false;
}
