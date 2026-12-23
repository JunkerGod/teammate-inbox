import fs from "node:fs";
import path from "node:path";
import { CONFIG_FILE, formatConfig, parseConfig } from "../config.mjs";
import { UserError } from "../errors.mjs";
import { getRepo, hasLabel, trustedConfig } from "../github.mjs";
import { SETTINGS_FILE, TOOL_DIR, hookState } from "../settings.mjs";
import { VERSION } from "../version.mjs";

/**
 * @template T
 * @param {() => T} read
 * @returns {T | null}
 */
function attempt(read) {
  try {
    return read();
  } catch {
    return null;
  }
}

/** @type {import("../main.mjs").Command} */
export function doctor({ gh, git, print, nodeVersion }) {
  let failed = false;
  /**
   * Runs one check. Prints what it returns, or the problem it throws.
   * @template T
   * @param {string} name
   * @param {() => [string, T]} test
   * @returns {T | null}
   */
  const check = (name, test) => {
    try {
      const [message, value] = test();
      print(`ok    ${name}: ${message}`);
      return value;
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      failed = true;
      print(`FAIL  ${name}: ${error.message}`);
      if (error.fix) print(`      Fix: ${error.fix}`);
      return null;
    }
  };
  const note = (/** @type {string} */ name, /** @type {string} */ message) => print(`note  ${name}: ${message}`);
  const skip = (/** @type {string} */ name) => print(`skip  ${name}: needs the checks above to pass first`);

  check("Node", () => {
    if (Number(nodeVersion.split(".")[0]) < 22) throw new UserError(`version ${nodeVersion} is too old.`, "Install Node 22 or later from https://nodejs.org.");
    return [nodeVersion, true];
  });
  const root = check("Git repo", () => { const dir = git.root(); return [dir, dir]; });
  const hasGh = check("GitHub CLI", () => [gh.run(["--version"]).split("\n")[0], true]);
  const viewer = hasGh && check("Signed in", () => { const login = gh.run(["api", "user", "--jq", ".login"]).trim(); return [`as ${login}`, login]; });
  if (!hasGh) skip("Signed in");

  const repo = viewer && root ? check("Repo access", () => {
    const r = getRepo(gh);
    if (!r.hasIssues) throw new UserError(`issues are turned off for ${r.fullName}.`, "Turn them on in the repo's settings on GitHub.");
    if (!r.canWrite) throw new UserError(`you can't label or assign issues in ${r.fullName}.`, "Ask an owner to give you triage or write access.");
    return [`${r.fullName}${r.isPublic ? " (public, so anyone can read your tasks)" : ""}`, r];
  }) : null;
  if (!(viewer && root)) skip("Repo access");

  const config = repo ? check("Config", () => {
    const local = attempt(() => fs.readFileSync(path.join(/** @type {string} */ (root), CONFIG_FILE), "utf8"));
    if (local !== null) parseConfig(local);
    const c = trustedConfig(repo);
    if (!c.team.has(repo.viewer.toLowerCase())) throw new UserError(`${repo.viewer} isn't in the team list.`, `Ask a teammate to add you to ${CONFIG_FILE} on ${repo.defaultBranch}.`);
    if (local !== null && formatConfig(parseConfig(local)) !== formatConfig(c)) note("Config", `your copy differs from the one on ${repo.defaultBranch}. Only the one on ${repo.defaultBranch} counts.`);
    return [`${[...c.team.values()].map((m) => m.name).join(", ")}`, c];
  }) : null;
  if (!repo) skip("Config");

  if (repo && config) {
    check("Label", () => {
      if (!hasLabel(gh, repo, config.label)) throw new UserError(`"${config.label}" doesn't exist in ${repo.fullName}.`, `Run: gh label create "${config.label}"`);
      return [config.label, true];
    });
  } else skip("Label");

  if (root) {
    check("Hook", () => {
      const settings = attempt(() => fs.readFileSync(path.join(root, SETTINGS_FILE), "utf8"));
      const { installed, disabled } = hookState(settings);
      if (disabled) throw new UserError(`hooks are turned off in ${SETTINGS_FILE}.`, "Remove disableAllHooks from that file.");
      if (!installed) return [`none in ${SETTINGS_FILE}. That's right if you use the plugin. If not, run: npx teammate-inbox@latest init`, true];
      const copy = attempt(() => fs.readFileSync(path.join(root, TOOL_DIR, "src/version.mjs"), "utf8"))?.match(/VERSION = "([^"]+)"/)?.[1];
      if (!copy) throw new UserError(`it's set up, but the tool is missing from ${TOOL_DIR}.`, "Run: npx teammate-inbox@latest init");
      if (copy !== VERSION) note("Hook", `the repo has version ${copy}, and you're running ${VERSION}. To update the repo, run: npx teammate-inbox@latest init`);
      return ["set up", true];
    });
  } else skip("Hook");

  print(failed ? "\nSomething needs fixing." : "\nAll good.");
  return failed ? 1 : 0;
}
