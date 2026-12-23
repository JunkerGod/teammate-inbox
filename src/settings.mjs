// Reads and changes .claude/settings.json without losing anything already in it.
import { UserError } from "./errors.mjs";

export const SETTINGS_FILE = ".claude/settings.json";
export const TOOL_DIR = ".claude/teammate-inbox";
const EVENTS = "startup|resume|clear|fork";
const HANDLER = { type: "command", command: "node", args: [`\${CLAUDE_PROJECT_DIR}/${TOOL_DIR}/cli.mjs`, "hook"], timeout: 20 };

export const HOOK_SUMMARY = JSON.stringify({ SessionStart: [{ matcher: EVENTS, hooks: [HANDLER] }] }, null, 2);

const isObject = (/** @type {unknown} */ v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** @param {any} handler */
const isOurs = (handler) => JSON.stringify([handler?.command, handler?.args]).includes(`${TOOL_DIR}/cli.mjs`);

/** @param {string | null} text */
function parse(text) {
  const by = "Fix the file by hand, then run init again. Nothing was changed.";
  /** @type {any} */
  let settings;
  try {
    settings = text === null || !text.trim() ? {} : JSON.parse(text.replace(/^\ufeff/, ""));
  } catch {
    throw new UserError(`${SETTINGS_FILE} isn't valid JSON.`, by);
  }
  const hooks = settings?.hooks;
  if (!isObject(settings) || (hooks !== undefined && !isObject(hooks)) || (hooks?.SessionStart !== undefined && !Array.isArray(hooks.SessionStart))) {
    throw new UserError(`${SETTINGS_FILE} doesn't have the shape Claude Code expects.`, by);
  }
  return settings;
}

/** @param {any} settings */
const groups = (settings) => settings.hooks?.SessionStart ?? [];

/** @param {string | null} text */
export function hookState(text) {
  const settings = parse(text);
  const handlers = groups(settings).flatMap((/** @type {any} */ g) => (Array.isArray(g?.hooks) ? g.hooks : []));
  return { installed: handlers.some(isOurs), disabled: settings.disableAllHooks === true };
}

/**
 * The parts of some JSON, with each string in one standard form.
 * @param {string} text
 */
const tokens = (text) => (text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^\s"{}[\]:,]+/g) ?? []).map((t) => (t.startsWith('"') ? JSON.stringify(JSON.parse(t)) : t)).join(" ");

/**
 * Adds our hook. Everything else keeps its value, order and indentation. A hook that already runs the tool is left
 * alone, because someone may have changed it on purpose.
 * @param {string | null} text The current file, or null if there isn't one.
 * @returns {string} The new file. The same text back if nothing needs to change.
 */
export function withHook(text) {
  if (text !== null && hookState(text).installed) return text;
  const settings = parse(text);
  // JavaScript drops repeated keys and rounds huge numbers. Don't write the file back if that would happen.
  if (text?.trim() && tokens(text.replace(/^\ufeff/, "")) !== tokens(JSON.stringify(settings))) {
    throw new UserError(`${SETTINGS_FILE} holds a repeated key or an unusual number, so it can't be changed safely. Nothing was changed.`, `Add this under "hooks" by hand, then run init again:\n${HOOK_SUMMARY}`);
  }
  settings.hooks ??= {};
  settings.hooks.SessionStart ??= [];
  settings.hooks.SessionStart.push({ matcher: EVENTS, hooks: [HANDLER] });
  const indent = text?.match(/^\s*\{\r?\n([ \t]+)/)?.[1] ?? "  ";
  const eol = text?.includes("\r\n") ? "\r\n" : "\n";
  return `${JSON.stringify(settings, null, indent)}\n`.replaceAll("\n", eol);
}
