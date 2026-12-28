/**
 * Whole characters. JavaScript strings are indexed by UTF-16 unit, but an
 * emoji or an accented letter can take several units, and a cursor or an edit
 * in the middle of one breaks it.
 */

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Split text into the characters a user sees. */
export function splitChars(text: string): string[] {
  if (/^[\x00-\x7f]*$/.test(text)) return text.split("");
  return Array.from(graphemes.segment(text), s => s.segment);
}

/** Column of the first unit of the character that `col` falls in. */
export function charStart(line: string, col: number): number {
  if (col >= line.length) return line.length;
  let start = 0;
  for (const char of splitChars(line)) {
    if (start + char.length > col) break;
    start += char.length;
  }
  return start;
}

/** Column `count` characters to the right of `col`, at most the line's end. */
export function charsRight(line: string, col: number, count: number): number {
  return Math.min(line.length, col + splitChars(line.slice(col)).slice(0, count).join("").length);
}

/** Column `count` characters to the left of `col`, at least 0. */
export function charsLeft(line: string, col: number, count: number): number {
  return splitChars(line.slice(0, col)).slice(0, -count).join("").length;
}
