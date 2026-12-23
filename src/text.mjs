// Text from GitHub is untrusted. Everything printed goes through here first.
/* eslint no-control-regex: "off" -- matching control characters is the point of this file */

// Whole colour and cursor sequences, so "ESC[31m" doesn't leave "[31m" behind.
const CSI = new RegExp("(?:\\u001b\\[|\\u009b)[0-?]*[ -/]*[@-~]", "g");
// Control characters except tab and newline.
const CONTROL = new RegExp("[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f]", "g");
// Characters that are invisible or reorder text, so a reader and an agent could see different things:
// direction marks and overrides, zero-width space, word joiners, byte order marks and Unicode tags.
// Zero-width joiners stay, because emoji and several scripts need them.
const HIDDEN = new RegExp("[\\u00ad\\u061c\\u180e\\u200b\\u200e\\u200f\\u202a-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]|[\\u{e0000}-\\u{e007f}]", "gu");

/**
 * Removes terminal control characters and invisible characters. Keeps tabs and newlines.
 * @param {string} text
 */
export function clean(text) {
  return text.replace(/\r\n?/g, "\n").replace(CSI, "").replace(CONTROL, "").replace(HIDDEN, "");
}

/**
 * Cleans text, flattens it to one line and limits its length.
 * @param {string} text
 * @param {number} [max]
 */
export function oneLine(text, max = 100) {
  const flat = clean(text).replace(/\s+/g, " ").trim();
  const chars = [...flat];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : flat;
}

/**
 * Cleans text and starts every line with "| ", so nothing inside it can pass as this tool's own output.
 * @param {string} text
 */
export function quote(text) {
  return clean(text).trim().split(/[\n\u2028\u2029]/).map((line) => `| ${line}`.trimEnd()).join("\n");
}

/**
 * Formats a date in the reader's own time zone, the same way in every locale.
 * @param {string} iso
 */
export function when(iso) {
  const d = new Date(iso);
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * @param {number} n
 * @param {string} one
 * @param {string} [many]
 */
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
