import test from "node:test";
import assert from "node:assert/strict";
import { wordForward, WORDForward, charLeft, charRight, goToLastLine } from "../motions.js";
import { handleNormalMode, type NormalModeContext } from "../modes/normal.js";
import { handleInsertMode, type InsertModeContext } from "../modes/insert.js";
import { handleVisualMode, type VisualModeContext } from "../modes/visual.js";
import { createInitialState } from "../state.js";
import { ESCAPE_SEQS } from "../keys.js";
import { charStart } from "../chars.js";
import { moveEditorCursorTo } from "../cursor.js";

function editor(initial: string, line = 0, col = 0, width = 80) {
  let text = initial;
  let cursor = { line, col };
  const state = createInitialState();
  state.mode = "normal";

  const input = (data: string) => {
    const lines = text.split("\n");
    if (data === ESCAPE_SEQS.home) cursor.col = 0;
    else if (data === ESCAPE_SEQS.up) cursor.line = Math.max(0, cursor.line - 1);
    else if (data === ESCAPE_SEQS.down) cursor.line = Math.min(lines.length - 1, cursor.line + 1);
    else if (data === ESCAPE_SEQS.left) {
      // Base editor wraps to the end of the previous line
      if (cursor.col > 0) cursor.col--;
      else if (cursor.line > 0) {
        cursor.line--;
        cursor.col = (lines[cursor.line] || "").length;
      }
    } else if (data === ESCAPE_SEQS.right) {
      // Base editor wraps to the start of the next line
      if (cursor.col < (lines[cursor.line] || "").length) cursor.col++;
      else if (cursor.line < lines.length - 1) {
        cursor.line++;
        cursor.col = 0;
      }
    } else if (data === ESCAPE_SEQS.newline) {
      const current = lines[cursor.line] || "";
      lines.splice(cursor.line, 1, current.slice(0, cursor.col), current.slice(cursor.col));
      text = lines.join("\n");
      cursor = { line: cursor.line + 1, col: 0 };
    } else if (!data.startsWith("\x1b")) {
      const current = lines[cursor.line] || "";
      lines[cursor.line] = current.slice(0, cursor.col) + data + current.slice(cursor.col);
      text = lines.join("\n");
      cursor.col += data.length;
    }
  };

  const normal: NormalModeContext = {
    state,
    superHandleInput: input,
    getText: () => text,
    getCursor: () => ({ ...cursor }),
    setText: value => { text = value; cursor = { line: value.split("\n").length - 1, col: value.split("\n").at(-1)!.length }; },
    moveCursorTo: (targetLine, targetCol) => {
      cursor = { line: targetLine, col: charStart(text.split("\n")[targetLine] ?? "", targetCol) };
    },
    getScreenRows: () => text.split("\n").flatMap((l, i) =>
      Array.from({ length: Math.max(1, Math.ceil(l.length / width)) }, (_, n) => ({ line: i, startCol: n * width }))),
    browseHistory: () => false,
    isShowingAutocomplete: () => false,
    undo() {}, redo() {},
  };
  const insert: InsertModeContext = { ...normal, superHandleInput: input };
  const visual: VisualModeContext = { ...normal, superHandleInput: input };
  return {
    state,
    normal,
    insert,
    key: (key: string) => handleNormalMode(key, normal),
    vkey: (key: string) => handleVisualMode(key, visual),
    type: input,
    escape: () => handleInsertMode("\x1b", insert),
    text: () => text,
    cursor: () => cursor,
  };
}

test("w and W skip indentation after crossing a line", () => {
  const lines = ["foo", "  bar"];
  assert.deepEqual(wordForward(lines, { line: 0, col: 0 }, 1).position, { line: 1, col: 2 });
  assert.deepEqual(WORDForward(lines, { line: 0, col: 0 }, 1).position, { line: 1, col: 2 });
});

test("word movement treats Unicode letters as a word", () => {
  assert.deepEqual(wordForward(["café next"], { line: 0, col: 0 }, 1).position, { line: 0, col: 5 });
});

test("cw behaves as ce and leaves following whitespace", () => {
  const e = editor("foo bar");
  e.key("c"); e.key("w"); e.type("X"); e.escape();
  assert.equal(e.text(), "X bar");
});

test("single dw at end of line preserves newline", () => {
  const e = editor("foo\n  bar baz");
  e.key("d"); e.key("w");
  assert.equal(e.text(), "\n  bar baz");
});

test("operator and motion counts multiply", () => {
  const e = editor("one two three four five six seven");
  e.key("2"); e.key("d"); e.key("3"); e.key("w");
  assert.equal(e.text(), "seven");
});

test("O opens an auto-indented line without replacing the buffer", () => {
  const e = editor("  foo\nbar", 0, 1);
  e.key("O"); e.type("X"); e.escape();
  assert.equal(e.text(), "  X\n  foo\nbar");
  assert.deepEqual(e.cursor(), { line: 0, col: 2 });
});

// --- h/l around line boundaries (Vim: h/l never cross lines) ---

test("l stops on the last character and does not wrap to the next line", () => {
  const e = editor("hello\nworld", 0, 4);
  e.key("l");
  assert.deepEqual(e.cursor(), { line: 0, col: 4 });
  e.key("l");
  assert.deepEqual(e.cursor(), { line: 0, col: 4 });
});

test("counted l clamps at the line end", () => {
  const e = editor("hello\nworld", 0, 0);
  e.key("1"); e.key("0"); e.key("l");
  assert.deepEqual(e.cursor(), { line: 0, col: 4 });
});

test("l on an empty line stays at column 0", () => {
  const e = editor("foo\n\nbar", 1, 0);
  e.key("l");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("h stops at column 0 and does not wrap to the previous line", () => {
  const e = editor("hello\nworld", 1, 1);
  e.key("h");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
  e.key("h");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("counted h clamps at column 0", () => {
  const e = editor("hello\nworld", 1, 3);
  e.key("1"); e.key("0"); e.key("h");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("visual mode l stops on the last character of the line", () => {
  const e = editor("hello\nworld", 0, 0);
  e.key("v");
  for (let i = 0; i < 8; i++) e.vkey("l");
  assert.deepEqual(e.cursor(), { line: 0, col: 4 });
});

test("visual mode h stops at column 0", () => {
  const e = editor("hello\nworld", 1, 2);
  e.key("v");
  for (let i = 0; i < 5; i++) e.vkey("h");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("charLeft/charRight motions stay on the same line", () => {
  const lines = ["hello", "world"];
  assert.deepEqual(charRight(lines, { line: 0, col: 4 }, 1).position, { line: 0, col: 4 });
  assert.deepEqual(charRight(lines, { line: 0, col: 0 }, 99).position, { line: 0, col: 4 });
  assert.deepEqual(charLeft(lines, { line: 1, col: 0 }, 1).position, { line: 1, col: 0 });
  assert.deepEqual(charLeft(lines, { line: 1, col: 4 }, 99).position, { line: 1, col: 0 });
});

// --- dl/dh at line boundaries ---

test("dl at the last character deletes it without joining lines", () => {
  const e = editor("hello\nworld", 0, 4);
  e.key("d"); e.key("l");
  assert.equal(e.text(), "hell\nworld");
  assert.deepEqual(e.cursor(), { line: 0, col: 3 });
});

test("dh at column 0 does nothing", () => {
  const e = editor("hello\nworld", 1, 0);
  e.key("d"); e.key("h");
  assert.equal(e.text(), "hello\nworld");
});

// --- x/X at line boundaries (Vim: never join lines) ---

test("x at end of line deletes last char and clamps cursor, never joins", () => {
  const e = editor("hello\nworld", 0, 4);
  e.key("x");
  assert.equal(e.text(), "hell\nworld");
  assert.deepEqual(e.cursor(), { line: 0, col: 3 });
  e.key("x");
  assert.equal(e.text(), "hel\nworld");
  assert.deepEqual(e.cursor(), { line: 0, col: 2 });
});

test("x on an empty line does nothing", () => {
  const e = editor("foo\n\nbar", 1, 0);
  e.key("x");
  assert.equal(e.text(), "foo\n\nbar");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("counted x clamps to the line end without joining", () => {
  const e = editor("hello\nworld", 0, 2);
  e.key("1"); e.key("0"); e.key("x");
  assert.equal(e.text(), "he\nworld");
  assert.deepEqual(e.cursor(), { line: 0, col: 1 });
});

test("X at column 0 does nothing", () => {
  const e = editor("hello\nworld", 1, 0);
  e.key("X");
  assert.equal(e.text(), "hello\nworld");
  assert.deepEqual(e.cursor(), { line: 1, col: 0 });
});

test("counted X deletes before the cursor, clamped to line start", () => {
  const e = editor("hello\nworld", 0, 4);
  e.key("3"); e.key("X");
  assert.equal(e.text(), "ho\nworld");
  assert.deepEqual(e.cursor(), { line: 0, col: 1 });
});

// --- G / gg target logical lines ---

test("G moves to the first non-blank of the last line", () => {
  const e = editor("foo\nbar\n   indented", 0, 1);
  e.key("G");
  assert.deepEqual(e.cursor(), { line: 2, col: 3 });
});

test("counted G moves to that line's first non-blank", () => {
  const e = editor("foo\n   bar\nbaz", 0, 0);
  e.key("2"); e.key("G");
  assert.deepEqual(e.cursor(), { line: 1, col: 3 });
});

test("gg moves to the first non-blank of the first line", () => {
  const e = editor("   foo\nbar", 1, 2);
  e.key("g"); e.key("g");
  assert.deepEqual(e.cursor(), { line: 0, col: 3 });
});

test("goToLastLine targets logical lines regardless of display wrapping", () => {
  // A very long first line would wrap over many visual rows; the motion must
  // still treat it as a single logical line.
  const longLine = "a".repeat(500);
  const lines = [longLine, "short"];
  assert.deepEqual(goToLastLine(lines, { line: 0, col: 0 }, lines.length).position, { line: 1, col: 0 });
});

test("moveEditorCursorTo sets the logical cursor position directly", () => {
  // moveCursorTo must not emulate arrow keys: the base editor moves by
  // visual (wrapped) rows, which lands on the wrong logical line when a
  // line wraps. Setting state directly is wrap-independent.
  const longLine = "a".repeat(500);
  const fake = {
    state: { lines: [longLine, "short", "  last"], cursorLine: 0, cursorCol: 0 },
    lastAction: {} as unknown,
    preferredVisualCol: 3 as number | null,
    setCursorCol(col: number) {
      this.state.cursorCol = col;
      this.preferredVisualCol = null;
    },
  };

  moveEditorCursorTo(fake, 2, 2);
  assert.equal(fake.state.cursorLine, 2);
  assert.equal(fake.state.cursorCol, 2);
  assert.equal(fake.lastAction, null);
  assert.equal(fake.preferredVisualCol, null);

  // Clamps line and column to the buffer
  moveEditorCursorTo(fake, 99, 99);
  assert.equal(fake.state.cursorLine, 2);
  assert.equal(fake.state.cursorCol, 6);
});

test("counted O repeats the inserted line like Vim", () => {
  const e = editor("  foo\nbar", 0, 0);
  e.key("3"); e.key("O"); e.type("X"); e.escape();
  assert.equal(e.text(), "  X\n  X\n  X\n  foo\nbar");
  assert.deepEqual(e.cursor(), { line: 2, col: 2 });
});

function editorWithEscapeSpy(initial: string) {
  const e = editor(initial);
  const passedThrough: string[] = [];
  const forward = e.normal.superHandleInput;
  e.normal.superHandleInput = data => {
    if (data === "\x1b") passedThrough.push(data);
    forward(data);
  };
  return { ...e, passedThrough };
}

test("Escape with no pending command reaches the app", () => {
  const e = editorWithEscapeSpy("foo bar");
  e.key("\x1b");
  assert.deepEqual(e.passedThrough, ["\x1b"]);
});

for (const keys of [["c"], ["d"], ["y"], ["3"], ["g"], ["f"], ["r"], ["d", "i"], ['"'], ['"', "a"], ["2", "d"]]) {
  test(`Escape after ${keys.join("")} cancels the command without reaching the app`, () => {
    const e = editorWithEscapeSpy("foo bar");
    for (const key of keys) e.key(key);
    e.key("\x1b");
    assert.deepEqual(e.passedThrough, []);
    e.key("w");
    assert.equal(e.text(), "foo bar");
    assert.equal(e.state.mode, "normal");
    assert.deepEqual(e.cursor(), { line: 0, col: 4 });
    e.key("\x1b");
    assert.deepEqual(e.passedThrough, ["\x1b"]);
  });
}

test("cancelled operator is not recorded for dot-repeat", () => {
  const e = editor("foo bar baz");
  e.key("x");
  e.key("c"); e.key("\x1b");
  e.key(".");
  assert.equal(e.text(), "o bar baz");
});

// --- j/k move by whole lines, gj/gk by screen rows ---

type Keys = { key: (key: string) => void; vkey: (key: string) => void; state: { mode: string } };
const press = (e: Keys, keys: string) => {
  for (const key of keys) (e.state.mode === "normal" ? e.key : e.vkey)(key);
};

const wrapped = `${"a".repeat(50)}\n${"b".repeat(8)}\n${"c".repeat(45)}`; // rows of 20

for (const [keys, from, to] of [
  ["j", [0, 5], [1, 5]],
  ["jj", [0, 25], [2, 25]], // back to column 25 after the short line
  ["2j", [0, 25], [2, 25]],
  ["9j", [0, 5], [2, 5]],
  ["9k", [2, 5], [0, 5]],
  ["k", [2, 25], [1, 7]],
  ["k", [0, 25], [0, 25]],
  ["j", [2, 5], [2, 5]],
  ["$jj", [0, 5], [2, 44]],
  ["jhj", [0, 25], [2, 6]],
  ["j0j", [0, 25], [2, 0]],
  ["vjj", [0, 25], [2, 25]],
  ["vj", [0, 25], [1, 8]], // onto the line break
  ["vjv", [0, 25], [1, 7]],
  ["gj", [0, 5], [0, 25]],
  ["3gj", [0, 5], [1, 5]],
  ["gk", [2, 5], [1, 5]],
  ["gkgk", [2, 5], [0, 45]],
  ["gk", [0, 5], [0, 5]],
  ["$gkgj", [0, 5], [0, 49]],
  ["gjj", [0, 5], [1, 7]],
  ["vgj", [0, 5], [0, 25]],
] as const) {
  test(`${keys} from ${from} goes to ${to} on wrapped lines`, () => {
    const e = editor(wrapped, from[0], from[1], 20);
    press(e, keys);
    assert.deepEqual(e.cursor(), { line: to[0], col: to[1] });
  });
}

test("j keeps the column across an empty line, even after a failed l", () => {
  const e = editor("abcdef\n\nabcdef", 0, 4);
  press(e, "jlj");
  assert.deepEqual(e.cursor(), { line: 2, col: 4 });
});

test("j lines up wide characters by display column", () => {
  const e = editor("abcdef\n日本語\na😀b", 0, 4);
  press(e, "j");
  assert.deepEqual(e.cursor(), { line: 1, col: 2 });
  press(e, "0lj"); // display column 2 is the second half of the emoji
  assert.deepEqual(e.cursor(), { line: 2, col: 1 });
});

test("j never lands inside a paste marker", () => {
  const e = editor("0123456789\nab [paste #1 +20 lines] cd", 0, 9);
  press(e, "j");
  assert.deepEqual(e.cursor(), { line: 1, col: 3 });
});

test("I goes to the first non-blank of the whole line and stays there", () => {
  for (const col of [0, 2, 25]) {
    const e = editor(`first\n  ${"x".repeat(50)}`, 1, col, 20);
    press(e, "I");
    assert.deepEqual(e.cursor(), { line: 1, col: 2 });
  }
});

// --- Operators at the edges of a line and of the text ---

const lines4 = "abcdef\nabc\n\nxy";

for (const [keys, from, text, to] of [
  // dl/cl/yl take exactly count characters
  ["dl", [0, 1], "acdef\nabc\n\nxy", [0, 1]],
  ["d2l", [0, 1], "adef\nabc\n\nxy", [0, 1]],
  ["d9l", [1, 1], "abcdef\na\n\nxy", [1, 0]],
  ["dl", [2, 0], lines4, [2, 0]],
  ["ylp", [0, 0], "aabcdef\nabc\n\nxy", [0, 1]],
  // yanking lines keeps the column
  ["yj", [0, 4], lines4, [0, 4]],
  ["yy", [0, 4], lines4, [0, 4]],
  ["Y", [0, 4], lines4, [0, 4]],
  ["yk", [1, 2], lines4, [0, 2]],
  ["yjj", [0, 4], lines4, [1, 2]],
  ["Vky", [1, 2], lines4, [0, 2]],
  // an operator with j/k fails when there is no line to go to
  ["dj", [3, 1], lines4, [3, 1]],
  ["d9j", [3, 1], lines4, [3, 1]],
  ["cj", [3, 1], lines4, [3, 1]],
  [">j", [3, 1], lines4, [3, 1]],
  ["dk", [0, 4], lines4, [0, 4]],
  ["xdj.", [3, 0], "abcdef\nabc\n\n", [3, 0]],
  ["d9j", [1, 1], "abcdef", [0, 0]],
  ["dk", [1, 1], "\nxy", [0, 0]],
  // the line break is part of a selection that reaches it
  ["v$d", [0, 3], "abcabc\n\nxy", [0, 3]],
  ["v$hd", [0, 3], "abc\nabc\n\nxy", [0, 2]],
  ["v$yP", [0, 3], "abcdef\ndef\nabc\n\nxy", [0, 3]],
  ["vjd", [0, 4], "abcd\nxy", [0, 3]],
  ["vd", [2, 0], "abcdef\nabc\nxy", [2, 0]],
  ["v$d", [3, 1], "abcdef\nabc\n\nx", [3, 0]],
  ["ylv$p", [0, 3], "abcdabc\n\nxy", [0, 3]],
  // cw on the last letter of a word stays in that word
  ["cw", [0, 5], "abcde\nabc\n\nxy", [0, 5]],
] as const) {
  test(`${keys} from ${from} works as in Vim`, () => {
    const e = editor(lines4, from[0], from[1]);
    press(e, keys);
    assert.equal(e.text(), text);
    assert.deepEqual(e.cursor(), { line: to[0], col: to[1] });
  });
}

test("v$ then > indents only the selected line", () => {
  const e = editor("ab\ncd");
  press(e, "v$>");
  assert.equal(e.text(), "  ab\ncd");
});

// --- Characters that take several UTF-16 units ---

for (const [keys, text, col] of [
  ["l", "a😀b👍🏽", 1],
  ["ll", "a😀b👍🏽", 3],
  ["9l", "a😀b👍🏽", 4],
  ["9lh", "a😀b👍🏽", 3],
  ["llh", "a😀b👍🏽", 1],
  ["le", "a😀b👍🏽", 3],
  ["lx", "ab👍🏽", 1],
  ["l2x", "a👍🏽", 1],
  ["llX", "ab👍🏽", 1],
  ["ldl", "ab👍🏽", 1],
  ["lvd", "ab👍🏽", 1],
  ["lvld", "a👍🏽", 1],
  ["lr9", "a9b👍🏽", 1],
  ["lylp", "a😀😀b👍🏽", 3],
  ["l~~", "a😀B👍🏽", 4],
] as const) {
  test(`${keys} treats an emoji as one character`, () => {
    const e = editor("a😀b👍🏽");
    press(e, keys);
    assert.equal(e.text(), text);
    assert.deepEqual(e.cursor(), { line: 0, col });
  });
}

test("the cursor never lands inside an emoji", () => {
  const fake = {
    state: { lines: ["a👍🏽"], cursorLine: 0, cursorCol: 0 },
    lastAction: null,
  };
  for (const [target, col] of [[0, 0], [1, 1], [2, 1], [4, 1], [5, 5], [9, 5]] as const) {
    moveEditorCursorTo(fake, 0, target);
    assert.equal(fake.state.cursorCol, col);
  }
});

// --- w with an operator at the end of a line and of the text ---

for (const [keys, before, from, text, to] of [
  ["dw", "foo bar", [0, 4], "foo ", [0, 3]],
  ["dw", "foo bar", [0, 6], "foo ba", [0, 5]],
  ["dw", "bar", [0, 0], "", [0, 0]],
  ["dW", "foo b.r", [0, 4], "foo ", [0, 3]],
  ["dw", "foo bar  ", [0, 4], "foo ", [0, 3]],
  ["dw", "hi 😀", [0, 3], "hi ", [0, 2]],
  ["d2w", "foo bar", [0, 0], "", [0, 0]],
  ["9dw", "a foo bar", [0, 2], "a ", [0, 1]],
  ["dw.", "one two three", [0, 4], "one ", [0, 3]],
  ["ywP", "foo bar", [0, 4], "foo barbar", [0, 6]],
  ["cwZ\x1b", "foo bar", [0, 4], "foo Z", [0, 4]],
  ["c2wZ\x1b", "a foo bar", [0, 1], "aZbar", [0, 1]],
  // the line break stays, unless a count goes on past it
  ["dw", "foo bar\nbaz", [0, 4], "foo \nbaz", [0, 3]],
  ["dw", "foo bar  \nbaz", [0, 4], "foo \nbaz", [0, 3]],
  ["ywP", "foo bar\nbaz", [0, 4], "foo barbar\nbaz", [0, 6]],
  ["d2w", "foo bar\nbaz qux", [0, 4], "foo qux", [0, 4]],
  // from the first word on, whole lines go
  ["d2w", "foo\nbar\nbaz", [0, 0], "baz", [0, 0]],
  ["dw", "\n  ", [0, 0], "  ", [0, 1]],
] as const) {
  test(`${JSON.stringify(keys)} on ${JSON.stringify(before)} from ${from} works as in Vim`, () => {
    const e = editor(before, from[0], from[1]);
    for (const key of keys) {
      if (e.state.mode !== "insert") e.key(key);
      else if (key === "\x1b") e.escape();
      else e.type(key);
    }
    assert.equal(e.text(), text);
    assert.deepEqual(e.cursor(), { line: to[0], col: to[1] });
  });
}
