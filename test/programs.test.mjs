// Runs the real program, with a stand-in gh or none at all. Nothing here reaches the network.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { explain } from "../src/gh.mjs";
import { resolveProgram } from "../src/exec.mjs";
import { VERSION } from "../src/version.mjs";
import { CONFIG, FakeGitHub, PACKAGE, file, run, tempDir } from "./helpers/fake.mjs";

const CLI = path.join(PACKAGE, "cli.mjs");
const windows = process.platform === "win32";
const start = (args, { cwd, dirs }) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8", env: { SystemRoot: process.env.SystemRoot, HOME: cwd, PATH: dirs.join(path.delimiter) } });

/** Puts a program called gh in its own folder. */
function standIn(cwd, script) {
  file(cwd, "bin dir/gh", `#!${process.execPath}\n${script}`);
  fs.chmodSync(path.join(cwd, "bin dir/gh"), 0o755);
  return path.join(cwd, "bin dir");
}

/** The hook explains itself in one line of JSON and never fails. */
function hookSays(hook, pattern) {
  assert.deepEqual([hook.status, hook.stderr], [0, ""]);
  assert.match(JSON.parse(hook.stdout).systemMessage, pattern);
}

test("without gh, commands and the hook both explain", (t) => {
  const cwd = tempDir(t);
  file(cwd, ".teammate-inbox.json", JSON.stringify(CONFIG));
  const list = start(["list"], { cwd, dirs: [cwd] });
  assert.equal(list.status, 1);
  assert.match(list.stderr, /gh\) isn't installed[^]*https:\/\/cli\.github\.com/);
  hookSays(start(["hook"], { cwd, dirs: [cwd] }), /gh\) isn't installed/);
});

test("the hook stays silent when some of the tool is missing", (t) => {
  const cwd = tempDir(t);
  fs.copyFileSync(CLI, path.join(cwd, "cli.mjs"));
  const hook = spawnSync(process.execPath, [path.join(cwd, "cli.mjs"), "hook"], { cwd, encoding: "utf8" });
  assert.deepEqual([hook.status, hook.stdout, hook.stderr], [0, "", ""]);
  assert.notEqual(spawnSync(process.execPath, [path.join(cwd, "cli.mjs"), "list"], { cwd }).status, 0);
});

test("a hanging gh can't hold the hook past its time budget", { skip: windows, timeout: 15_000 }, (t) => {
  const cwd = tempDir(t);
  file(cwd, ".teammate-inbox.json", JSON.stringify(CONFIG));
  const from = Date.now();
  const hook = start(["hook"], { cwd, dirs: [standIn(cwd, "setTimeout(() => {}, 60000);")] });
  hookSays(hook, /took too long/);
  assert.ok(Date.now() - from < 11_000);
});

test("offline, signed out or in a cloud session, commands and the hook both explain", { skip: windows }, (t) => {
  for (const [message, pattern] of [
    ["error connecting to api.github.com", /Couldn't reach GitHub/],
    ["gh: GitHub GraphQL is not available from Claude Code sessions. Use gh api repos/{owner}/{repo}/... instead. (HTTP 403)", /can't run in a Claude Code cloud session[^]*your own computer/],
    ["To get started with GitHub CLI, please run:  gh auth login", /isn't signed in/],
  ]) {
    const cwd = tempDir(t);
    file(cwd, ".teammate-inbox.json", JSON.stringify(CONFIG));
    const dirs = [standIn(cwd, `console.error(${JSON.stringify(message)}); process.exit(1);`)];
    assert.match(start(["list"], { cwd, dirs }).stderr, pattern);
    hookSays(start(["hook"], { cwd, dirs }), pattern);
  }
});

test("arguments reach gh exactly as given, with no shell in between", { skip: windows }, async (t) => {
  const cwd = tempDir(t);
  const dirs = [standIn(cwd, `require("fs").writeFileSync(${JSON.stringify(path.join(cwd, "args.json"))}, JSON.stringify(process.argv.slice(2)));`)];
  const code = `import { createGh } from ${JSON.stringify(pathToFileURL(path.join(PACKAGE, "src/gh.mjs")).href)}; createGh({ cwd: process.cwd() }).run(["x", "$(touch pwned); \`touch pwned\` && 'a \\"b\\" %PATH%"]);`;
  execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd, env: { PATH: dirs[0] } });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, "args.json"), "utf8")), ["x", "$(touch pwned); `touch pwned` && 'a \"b\" %PATH%"]);
  assert.equal(fs.existsSync(path.join(cwd, "pwned")), false);
});

test("on Windows, a gh.exe in the repo is never used", (t) => {
  const cwd = tempDir(t);
  file(cwd, "gh.exe", "");
  assert.throws(() => resolveProgram("gh", { platform: "win32", env: { Path: ".;;relative" } }), { code: "ENOENT" });
});

test("explains gh's errors without passing on control characters", () => {
  assert.match(explain({ message: "x", stderr: "\u001b[31mHTTP 401: Bad credentials" }).message, /isn't signed in/);
  assert.match(explain({ message: "x", stderr: "no git remotes found" }).message, /isn't linked/);
  assert.match(explain({ message: "x", code: "ETIMEDOUT" }).message, /too long/);
  assert.match(explain({ message: "x", stderr: "gh: Could not resolve to a Repository with the name 'team/app'." }).message, /can't find this repo, or your account can't see it/);
  assert.equal(explain({ message: "x", stderr: "\u001b[31mOdd\u0007" }).message, "GitHub said: Odd");
});

test("every copy of the version matches", () => {
  const json = (name) => JSON.parse(fs.readFileSync(path.join(PACKAGE, name), "utf8"));
  assert.equal(json("package.json").version, VERSION);
  assert.equal(json(".claude-plugin/plugin.json").version, VERSION);
  assert.match(fs.readFileSync(path.join(PACKAGE, "CHANGELOG.md"), "utf8"), new RegExp(`^## ${VERSION.replaceAll(".", "\\.")}\\b`, "m"));
});

test("the npm package holds only what it should, installs into a repo and works from there", { timeout: 120_000 }, async (t) => {
  const cwd = tempDir(t);
  const npmCli = process.env.npm_execpath ?? execFileSync(windows ? "where" : "which", ["npm"], { encoding: "utf8" }).split(/\r?\n/)[0];
  const npm = (args, dir) => (/\.c?js$/.test(fs.realpathSync(npmCli)) ? execFileSync(process.execPath, [fs.realpathSync(npmCli), ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    : execFileSync("npm", args, { cwd: dir, encoding: "utf8", shell: windows, stdio: ["ignore", "pipe", "pipe"] }));
  const packed = JSON.parse(npm(["pack", "--json", "--pack-destination", cwd], PACKAGE));
  const info = Array.isArray(packed) ? packed[0] : Object.values(packed)[0];
  const files = info.files.map((f) => f.path);
  const allowed = /^(cli\.mjs|package\.json|LICENSE|README\.md|SECURITY\.md|CHANGELOG\.md|docs\/protocol\.md|src\/.+\.mjs|skills\/[\w-]+\/SKILL\.md|assets\/icon\.png|hooks\/hooks\.json|\.claude-plugin\/(plugin|marketplace)\.json)$/;
  assert.deepEqual(files.filter((f) => !allowed.test(f)), []);
  for (const needed of ["cli.mjs", "LICENSE", "README.md", "src/main.mjs", "skills/complete-tasks/SKILL.md", "hooks/hooks.json"]) assert.ok(files.includes(needed), needed);

  file(cwd, "package.json", "{}");
  npm(["install", "--offline", "--no-audit", "--no-fund", `./${info.filename}`], cwd);
  const installed = path.join(cwd, "node_modules/teammate-inbox");
  assert.equal(execFileSync(process.execPath, [path.join(installed, "cli.mjs"), "--version"], { encoding: "utf8" }).trim(), VERSION);

  // Set up a repo from the installed package, then use the copy it leaves in the repo.
  const github = new FakeGitHub();
  github.issue();
  const { main: installedMain } = await import(pathToFileURL(path.join(installed, "src/main.mjs")).href);
  assert.equal((await run(github, ["init", "--yes", "--member", "alex=Alex"], { cwd, entry: installedMain, packageRoot: installed })).code, 0);
  const copy = path.join(cwd, ".claude/teammate-inbox");
  assert.equal(execFileSync(process.execPath, [path.join(copy, "cli.mjs"), "--version"], { encoding: "utf8" }).trim(), VERSION);
  const { main: copiedMain } = await import(pathToFileURL(path.join(copy, "src/main.mjs")).href);
  assert.match((await run(github, ["list"], { cwd, entry: copiedMain, packageRoot: copy })).out, /Task #1/);
  assert.match((await run(github, ["init", "--yes"], { cwd, entry: copiedMain, packageRoot: copy })).err, /npx github:JunkerGod\/teammate-inbox init/);
});
