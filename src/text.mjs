// Text from GitHub is untrusted. Everything printed goes through here first.
/* eslint no-control-regex: "off", no-misleading-character-class: "off" -- matching odd characters is the point of this file */

// Whole colour and cursor sequences, so "ESC[31m" doesn't leave "[31m" behind.
const CSI = new RegExp("(?:\\u001b\\[|\\u009b)[0-?]*[ -/]*[@-~]", "g");
// Control characters except tab and newline.
const CONTROL = new RegExp("[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f]", "g");
// Characters that are invisible or reorder text, so a reader and an agent could see different things:
// direction marks and overrides, zero-width space, word joiners, byte order marks and Unicode tags.
// Also blank letters, and variation selectors, which can carry a whole hidden message. A selector straight after an emoji stays.
const HIDDEN = new RegExp("[\\u00ad\\u034f\\u061c\\u115f\\u1160\\u17b4\\u17b5\\u180b-\\u180f\\u200b\\u200e\\u200f\\u202a-\\u202e\\u2060-\\u206f\\u2800\\u3164\\ufeff\\uffa0\\ufff0-\\ufffb"
  + "\\u{1d173}-\\u{1d17a}\\u{e0000}-\\u{e0fff}]|(?<!\\p{Emoji})[\\ufe00-\\ufe0f]", "gu");
// Emoji and several scripts need single zero-width joiners. A run of them has no use except hiding something.
const JOINERS = new RegExp("(?:\\u200c|\\u200d){2,}", "g");

/**
 * Removes terminal control characters and invisible characters. Keeps tabs and newlines.
 * @param {string} text
 */
export function clean(text) {
  return text.replace(/\r\n?/g, "\n").replace(CSI, "").replace(CONTROL, "").replace(HIDDEN, "").replace(JOINERS, "");
}

// HTML comments, and link definitions such as "[//]: # (text)". Not footnotes, which do show.
const UNSEEN = /<!--|^[ \t>]*\[(?!\^)[^\]\n]+\]:[ \t]*(?:\n[ \t]*)?(?:<[^>\n]*>|\S+)(?:[ \t]*$|[ \t]+["'(])/m;

/**
 * Whether GitHub's page may leave out part of some Markdown. A person reading it there would then see less than an agent
 * does. This looks inside code too, where the text does show, because a false alarm is better than a miss.
 * @param {string} markdown
 */
export const mayHide = (markdown) => UNSEEN.test(clean(markdown));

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
