import fs from "node:fs";
import path from "node:path";
import { UserError } from "./errors.mjs";
import { clean } from "./text.mjs";

export const CONFIG_FILE = ".teammate-inbox.json";
export const DEFAULT_LABEL = "for-agent";
const LOGIN = /^[a-z\d][a-z\d_-]{0,38}$/i;
const EXAMPLE = '{ "version": 1, "label": "for-agent", "team": { "alex": "Alex", "sam": "Sam" } }';

/**
 * @typedef {{ login: string, name: string }} Member
 * @typedef {{ label: string, team: Map<string, Member> }} Config Team keys are lower-case logins.
 */

/** @param {string} login */
export const isLogin = (login) => LOGIN.test(login);

/** @param {string} name */
export const isName = (name) => name.trim() === name && name.length > 0 && [...name].length <= 40 && clean(name) === name && !/[\n\t\u2028\u2029]/.test(name);

/**
 * Reads and checks the config. Every problem is reported at once.
 * @param {string} text
 * @param {string} [where] Which copy this is, for the error message.
 * @returns {Config}
 */
export function parseConfig(text, where = CONFIG_FILE) {
  /** @type {any} */
  let data;
  try {
    data = JSON.parse(text.replace(/^\ufeff/, ""));
  } catch (error) {
    throw new UserError(`${where} isn't valid JSON: ${clean(/** @type {Error} */ (error).message)}`, `It should look like this: ${EXAMPLE}`);
  }
  const isObject = (/** @type {unknown} */ v) => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(data)) throw new UserError(`${where} must hold a JSON object.`, `It should look like this: ${EXAMPLE}`);

  /** @type {string[]} */
  const problems = [];
  for (const key of Object.keys(data)) {
    if (!["version", "label", "team"].includes(key)) problems.push(`"${clean(key)}" isn't a setting. The settings are version, label and team.`);
  }
  if (data.version !== 1) problems.push(data.version > 1 ? "This config is for a newer teammate-inbox. Update the tool." : '"version" must be 1.');
  const label = data.label ?? DEFAULT_LABEL;
  if (typeof label !== "string" || !label.trim() || label.length > 50 || label.includes(",") || clean(label) !== label || /[\n\t]/.test(label)) {
    problems.push('"label" must be 1 to 50 characters on one line, with no commas.');
  }
  /** @type {Config["team"]} */
  const team = new Map();
  if (!isObject(data.team) || !Object.keys(data.team).length) {
    problems.push('"team" must list at least one person, as "github-login": "Display name".');
  } else {
    for (const [login, name] of Object.entries(data.team)) {
      const shown = clean(login);
      if (!isLogin(login)) problems.push(`"${shown}" isn't a GitHub login. Use the name from their profile address, without the @.`);
      else if (typeof name !== "string" || !isName(name)) problems.push(`The display name for "${shown}" must be 1 to 40 characters on one line.`);
      else if (team.has(login.toLowerCase())) problems.push(`"${shown}" is listed twice. GitHub logins ignore capitals.`);
      else team.set(login.toLowerCase(), { login, name });
    }
  }
  if (problems.length) throw new UserError(`${where} has ${problems.length === 1 ? "a problem" : "problems"}:\n${problems.map((p) => `  - ${p}`).join("\n")}`, `It should look like this: ${EXAMPLE}`);
  return { label, team };
}

/**
 * The nearest folder, from this one up, that holds a config file.
 * @param {string} from
 */
export function findRoot(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, CONFIG_FILE))) return dir;
    if (dir === path.dirname(dir)) return null;
  }
}

/**
 * The label in the config on disk. Files on disk aren't trusted, so check it against the config on GitHub.
 * @param {string} cwd
 */
export function guessLabel(cwd) {
  try {
    return parseConfig(fs.readFileSync(path.join(findRoot(cwd) ?? cwd, CONFIG_FILE), "utf8")).label;
  } catch {
    return DEFAULT_LABEL;
  }
}

/** @param {Config} config */
export const formatConfig = (config) =>
  `${JSON.stringify({ version: 1, label: config.label, team: Object.fromEntries([...config.team.values()].map((m) => [m.login, m.name])) }, null, 2)}\n`;
