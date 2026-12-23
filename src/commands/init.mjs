import fs from "node:fs";
import path from "node:path";
import { CONFIG_FILE, DEFAULT_LABEL, formatConfig, isLogin, isName, parseConfig } from "../config.mjs";
import { UserError } from "../errors.mjs";
import { getRepo, hasLabel } from "../github.mjs";
import { HOOK_SUMMARY, SETTINGS_FILE, TOOL_DIR, withHook } from "../settings.mjs";
import { clean, oneLine } from "../text.mjs";

const SKILLS = ["complete-tasks", "check-status"];
const PLUGIN_CLI = "${CLAUDE_PLUGIN_ROOT}/cli.mjs";
const SKILL_MARK = "installed-by: teammate-inbox";

/** @typedef {{ file: string, action: "create" | "update" | "remove", text: string | null, note?: string }} Change */

/** @param {string} file */
function read(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (/** @type {any} */ (error).code === "ENOENT") return null;
    throw new UserError(`Couldn't read ${file}: ${/** @type {any} */ (error).code}.`);
  }
}

/** @param {string | null} text */
const sameEol = (text) => text?.replaceAll("\r\n", "\n");

/**
 * Every file under a folder, as paths with forward slashes.
 * @param {string} dir
 * @returns {string[]}
 */
function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/")).sort();
}

/**
 * @param {string[]} entries Each is "login" or "login=Name".
 * @returns {import("../config.mjs").Member[]}
 */
function parseMembers(entries) {
  return entries.map((entry) => {
    const at = entry.indexOf("=");
    const login = (at < 0 ? entry : entry.slice(0, at)).trim().replace(/^@/, "");
    const name = at < 0 ? login : entry.slice(at + 1).trim();
    if (!isLogin(login)) throw new UserError(`"${oneLine(login)}" isn't a GitHub login.`, 'Write each person as login or login=Name, such as sam=Sam or "sam=Sam Lee".');
    if (!isName(name)) throw new UserError(`The name for ${login} must be 1 to 40 characters on one line.`);
    return { login, name };
  });
}

/**
 * The tool's own files, copied into the repo so that teammates have nothing to install and every version is reviewed.
 * @param {string} packageRoot
 */
function toolFiles(packageRoot) {
  const names = ["cli.mjs", "LICENSE", ...filesIn(path.join(packageRoot, "src")).map((f) => `src/${f}`)];
  return names.map((name) => ({ file: `${TOOL_DIR}/${name}`, text: fs.readFileSync(path.join(packageRoot, name), "utf8") }));
}

/** @param {string} packageRoot */
function skillFiles(packageRoot) {
  return SKILLS.map((name) => ({
    file: `.claude/skills/${name}/SKILL.md`,
    text: fs.readFileSync(path.join(packageRoot, "skills", name, "SKILL.md"), "utf8").replaceAll(PLUGIN_CLI, `\${CLAUDE_PROJECT_DIR}/${TOOL_DIR}/cli.mjs`),
  }));
}

/** @type {import("../main.mjs").Command} */
export async function init({ gh, git, print, ask, packageRoot }, { values }) {
  if (!fs.existsSync(path.join(packageRoot, "skills"))) throw new UserError("This copy of the tool can't run init.", "Run: npx teammate-inbox@latest init");
  const root = git.root();
  const repo = getRepo(gh);
  const oldConfig = read(path.join(root, CONFIG_FILE));

  /** @type {import("../config.mjs").Config} */
  const config = oldConfig === null ? { label: DEFAULT_LABEL, team: new Map() } : parseConfig(oldConfig);
  let members = parseMembers(/** @type {string[]} */ (values.member ?? []));
  if (oldConfig === null) {
    if (!members.length) {
      if (!ask) throw new UserError("Who is on the team?", "Add each teammate, such as: teammate-inbox init --member sam=Sam");
      members = parseMembers((await ask("Your teammates' GitHub logins, separated by commas (such as sam=Sam, kim=Kim): ")).split(",").map((s) => s.trim()).filter(Boolean));
    }
    if (!members.some((m) => m.login.toLowerCase() === repo.viewer.toLowerCase())) members.unshift({ login: repo.viewer, name: repo.viewer });
  }
  for (const m of members) config.team.set(m.login.toLowerCase(), m);

  /** @type {Change[]} */
  const changes = [];
  const add = (/** @type {string} */ file, /** @type {string} */ text, /** @type {string} */ note = "") => {
    const old = read(path.join(root, file));
    if (sameEol(old) !== sameEol(text)) changes.push({ file, text, action: old === null ? "create" : "update", note });
  };

  if (oldConfig === null || members.length) add(CONFIG_FILE, formatConfig(config), formatConfig(config));
  const tool = toolFiles(packageRoot);
  for (const { file, text } of tool) add(file, text);
  for (const name of filesIn(path.join(root, TOOL_DIR))) {
    const file = `${TOOL_DIR}/${name}`;
    if (!tool.some((t) => t.file === file)) changes.push({ file, text: null, action: "remove", note: "not part of this version" });
  }
  for (const { file, text } of skillFiles(packageRoot)) {
    const old = read(path.join(root, file));
    if (old !== null && !old.includes(SKILL_MARK)) {
      throw new UserError(`${file} already exists and isn't from teammate-inbox. Nothing was changed.`, "Rename that skill, or use the teammate-inbox plugin instead, where the names can't clash.");
    }
    add(file, text);
  }
  const oldSettings = read(path.join(root, SETTINGS_FILE));
  const newSettings = withHook(oldSettings);
  if (newSettings !== oldSettings) add(SETTINGS_FILE, newSettings, `Everything already in the file stays. This hook is set:\n${HOOK_SUMMARY}`);
  const needsLabel = !hasLabel(gh, repo, config.label);

  if (!changes.length && !needsLabel) {
    print("Already set up. Nothing to change.");
    return;
  }
  print(`Changes for ${repo.fullName} in ${root}:\n`);
  if (needsLabel) print(`  create  the "${config.label}" label on GitHub`);
  const quiet = changes.filter((c) => c.file.startsWith(`${TOOL_DIR}/`) && c.action !== "remove");
  if (quiet.length) print(`  ${quiet.every((c) => c.action === "create") ? "create" : "update"}  ${TOOL_DIR}/ (${quiet.length === 1 ? "1 file" : `${quiet.length} files`}: the tool itself)`);
  for (const c of changes.filter((x) => !quiet.includes(x))) {
    print(`  ${c.action}  ${c.file}`);
    if (c.note) print(clean(c.note).trimEnd().split("\n").map((line) => `          ${line}`).join("\n"));
  }
  const ignored = git.ignored([CONFIG_FILE, SETTINGS_FILE, `${TOOL_DIR}/cli.mjs`, ...SKILLS.map((s) => `.claude/skills/${s}/SKILL.md`)]);
  if (ignored.length) print(`\nWarning: git ignores ${ignored.join(", ")}, so teammates won't get ${ignored.length === 1 ? "it" : "them"}. Change .gitignore, or add with git add -f.`);

  if (values["dry-run"]) {
    print("\nDry run: nothing was changed.");
    return;
  }
  if (!values.yes) {
    if (!ask) throw new UserError("init asks before it changes anything, and there's no terminal to ask in.", "Check the list above, then run it again with --yes.");
    if (!/^y(es)?$/i.test(await ask("\nMake these changes? (y/N) "))) {
      print("Nothing was changed.");
      return;
    }
  }

  for (const { file, text } of changes) {
    const target = path.join(root, file);
    if (text === null) {
      fs.rmSync(target);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  if (needsLabel) {
    try {
      gh.run(["label", "create", config.label, "--repo", repo.fullName, "--description=A task for a teammate's coding agent", "--color=5319E7"]);
    } catch (error) {
      throw new UserError(`The files are in place, but the label couldn't be created. ${/** @type {Error} */ (error).message}`, `Ask someone who can edit ${repo.fullName} to run init, or to create a label called ${config.label}.`);
    }
  }
  print(`\nDone. Next, commit these and merge them into ${repo.defaultBranch}:\n\n  git add ${CONFIG_FILE} ${SETTINGS_FILE} ${TOOL_DIR} ${SKILLS.map((s) => `.claude/skills/${s}`).join(" ")}\n\nNothing works until they're there, because that's the only place the team list is read from.`);
  print(`Everyone in ${CONFIG_FILE} can send work to your agents, so review any change to it.`);
}
