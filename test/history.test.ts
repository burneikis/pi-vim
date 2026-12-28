import test from "node:test";
import assert from "node:assert/strict";
import { Editor } from "@mariozechner/pi-tui";
import { browseHistory, getScreenRows, moveEditorCursorTo } from "../cursor.js";
import { handleNormalMode, type NormalModeContext } from "../modes/normal.js";
import { createInitialState } from "../state.js";

/** Normal mode on pi's real editor, wrapped to rows of 20 columns. */
function realEditor(text: string, history: string[]) {
  const tui: any = { requestRender() {}, terminal: { rows: 40, columns: 21 } };
  const theme: any = { borderColor: (s: string) => s, selectList: {} };
  const editor = new Editor(tui, theme);
  const input = (data: string) => editor.handleInput(data);
  for (const prompt of history) editor.addToHistory(prompt);
  editor.setText(text);

  const ctx: NormalModeContext = {
    state: { ...createInitialState(), mode: "normal" },
    superHandleInput: input,
    getText: () => editor.getText(),
    getCursor: () => editor.getCursor(),
    setText: value => editor.setText(value),
    moveCursorTo: (line, col) => moveEditorCursorTo(editor as any, line, col),
    getScreenRows: () => getScreenRows(editor as any),
    browseHistory: direction => browseHistory(editor as any, direction, input),
    isShowingAutocomplete: () => editor.isShowingAutocomplete(),
    undo() {}, redo() {},
  };
  editor.render(21);
  return {
    press: (keys: string) => { for (const key of keys) handleNormalMode(key, ctx); },
    moveTo: ctx.moveCursorTo,
    text: ctx.getText,
    cursor: ctx.getCursor,
  };
}

const long = "Fix the login test and then check why the build is slow";

test("k in an empty editor recalls older prompts and j comes back", () => {
  const e = realEditor("", ["one", "two\nlines", long]);
  e.press("k");
  assert.equal(e.text(), long);
  e.press("k"); // one press, although this prompt wraps over several rows
  assert.equal(e.text(), "two\nlines");
  e.press("G9k"); // up to its first line, no further
  assert.equal(e.text(), "two\nlines");
  e.press("k");
  assert.equal(e.text(), "one");
  e.press("k");
  assert.equal(e.text(), "one");
  e.press("j");
  assert.equal(e.text(), "two\nlines");
  e.press("Gj");
  assert.equal(e.text(), long);
  e.press("j");
  assert.equal(e.text(), "");
  e.press("3k");
  assert.equal(e.text(), "one");
});

test("j and k do nothing on a one-line draft, wrapped or not", () => {
  for (const draft of [long, "short draft"]) {
    const e = realEditor(draft, ["one"]);
    e.moveTo(0, 5);
    for (const key of ["j", "k"]) {
      e.press(key);
      assert.equal(e.text(), draft);
      assert.deepEqual(e.cursor(), { line: 0, col: 5 });
    }
  }
});

test("gj and gk follow the editor's word wrapping and leave history alone", () => {
  const e = realEditor(long, ["one"]); // Fix the login test |and then check why |the build is slow
  e.moveTo(0, 2);
  e.press("gj");
  assert.deepEqual(e.cursor(), { line: 0, col: 21 });
  e.press("gj");
  assert.deepEqual(e.cursor(), { line: 0, col: 40 });
  e.press("gkgkgk");
  assert.deepEqual(e.cursor(), { line: 0, col: 2 });
  assert.equal(e.text(), long);
});
