import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FakeGitHub, PACKAGE, file, run, tempDir } from "./helpers/fake.mjs";

const read = (cwd, name) => fs.readFileSync(path.join(cwd, name), "utf8");
const snapshot = (cwd) => Object.fromEntries(fs.readdirSync(cwd, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.join(e.parentPath, e.name), fs.readFileSync(path.join(e.parentPath, e.name), "utf8")]));
const YES = ["init", "--yes", "--member", "alex=Alex", "--member", "kim"];

test("sets up a new repo, adds the person running it, and does nothing the second time", async (t) => {
  const github = new FakeGitHub();
  github.labels = [];
  const cwd = tempDir(t);
  const { code, out } = await run(github, YES, { cwd });
  assert.equal(code, 0);
  assert.match(out, /create {2}\.teammate-inbox\.json[^]*merge them into main[^]*git add/);
  assert.deepEqual(JSON.parse(read(cwd, ".teammate-inbox.json")).team, { sam: "sam", alex: "Alex", kim: "kim" });
  assert.deepEqual(github.labels, ["for-agent"]);
  const skill = read(cwd, ".claude/skills/complete-tasks/SKILL.md");
  assert.match(skill, /disable-model-invocation: true/);
  assert.match(skill, /\$\{CLAUDE_SKILL_DIR\}\/\.\.\/\.\.\/teammate-inbox\/cli\.mjs" list/);
  assert.match(skill, /^allowed-tools: Bash\(node "\$\{CLAUDE_SKILL_DIR\}\/\.\.\/\.\.\/teammate-inbox\/cli\.mjs" list\)/m);
  assert.doesNotMatch(skill, /PLUGIN_ROOT/);
  assert.match(read(cwd, ".claude/skills/send-task/SKILL.md"), /ask if you should send it/);

  const before = snapshot(cwd);
  for (const argv of [["init", "--yes"], YES]) assert.match((await run(github, argv, { cwd })).out, /Already set up/);
  assert.deepEqual(snapshot(cwd), before);
});

test("keeps everything in an existing settings file", async (t) => {
  const cwd = tempDir(t);
  const mine = {
    permissions: { allow: ["Bash(npm test)"] }, model: "x",
    hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "fmt" }] }], SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }] }, env: { A: "1" },
  };
  file(cwd, ".claude/settings.json", JSON.stringify(mine, null, "\t").replaceAll("\n", "\r\n"));
  await run(new FakeGitHub(), YES, { cwd });
  const text = read(cwd, ".claude/settings.json");
  assert.match(text, /\r\n\t"permissions"/);
  const after = JSON.parse(text);
  assert.deepEqual(Object.keys(after), Object.keys(mine));
  assert.equal(after.hooks.SessionStart.length, 2);
  after.hooks.SessionStart.pop();
  assert.deepEqual(after, mine);
});

test("updates the tool, and leaves a hook someone changed and the config alone", async (t) => {
  const github = new FakeGitHub();
  const cwd = tempDir(t);
  await run(github, YES, { cwd });
  const settings = JSON.parse(read(cwd, ".claude/settings.json"));
  const custom = { type: "command", command: './setup.sh && node "$CLAUDE_PROJECT_DIR/.claude/teammate-inbox/cli.mjs" hook', timeout: 5 };
  settings.hooks.SessionStart[0].hooks[0] = custom;
  file(cwd, ".claude/settings.json", JSON.stringify(settings));
  file(cwd, ".claude/teammate-inbox/src/old.mjs", "// from an older version");
  file(cwd, ".claude/teammate-inbox/cli.mjs", "// old");
  file(cwd, ".teammate-inbox.json", '{"version":1,"label":"work","team":{"sam":"Sam","alex":"A"}}');
  const { out } = await run(github, ["init", "--yes", "--member", "new=New"], { cwd });
  assert.match(out, /remove {2}\.claude\/teammate-inbox\/src\/old\.mjs/);
  assert.equal(fs.existsSync(path.join(cwd, ".claude/teammate-inbox/src/old.mjs")), false);
  const hooks = JSON.parse(read(cwd, ".claude/settings.json")).hooks.SessionStart;
  assert.equal(hooks.length, 1);
  assert.deepEqual(hooks[0].hooks, [custom]);
  assert.deepEqual(JSON.parse(read(cwd, ".teammate-inbox.json")), { version: 1, label: "work", team: { sam: "Sam", alex: "A", new: "New" } });
  assert.ok(github.labels.includes("work"));
});

test("asks first, and changes nothing without a yes", async (t) => {
  const github = new FakeGitHub();
  github.labels = [];
  const cwd = tempDir(t);
  const answers = ["alex=Alex", ""];
  assert.match((await run(github, ["init"], { cwd, ask: async () => answers.shift() })).out, /Nothing was changed/);
  assert.match((await run(github, ["init"], { cwd })).err, /--member/);
  assert.match((await run(github, ["init", "--member", "alex"], { cwd })).err, /--yes/);
  assert.deepEqual(snapshot(cwd), {});
  assert.equal(github.writes().length, 0);
  assert.equal((await run(github, ["init", "--member", "alex"], { cwd, ask: async () => "y" })).code, 0);
  assert.ok(fs.existsSync(path.join(cwd, ".teammate-inbox.json")));
});

test("stops before changing anything it can't safely change", async (t) => {
  for (const [name, text, pattern] of [
    [".claude/settings.json", "{ // comment\n}", /isn't valid JSON/], [".claude/settings.json", '{"hooks":{"SessionStart":{}}}', /shape/], [".claude/settings.json", "[]", /shape/],
    [".claude/settings.json", '{"a":1,"a":2}', /repeated key[^]*SessionStart/], [".claude/settings.json", '{"n":12345678901234567890}', /unusual number/],
    [".claude/skills/check-status/SKILL.md", "---\nname: check-status\n---\nmine", /isn't from teammate-inbox/], [".teammate-inbox.json", '{"version":1}', /at least one person/],
  ]) {
    const cwd = tempDir(t);
    file(cwd, name, text);
    const before = snapshot(cwd);
    const { code, err } = await run(new FakeGitHub(), YES, { cwd });
    assert.equal(code, 1);
    assert.match(err, pattern);
    assert.deepEqual(snapshot(cwd), before);
  }
});

test("never goes through a link, so it can't touch files outside the repo", { skip: process.platform === "win32" }, async (t) => {
  for (const link of [".claude", ".claude/teammate-inbox", ".claude/skills", ".claude/settings.json", ".teammate-inbox.json"]) {
    const outside = tempDir(t), cwd = tempDir(t);
    file(outside, "thesis.txt", "keep me");
    const target = link.endsWith(".json") ? path.join(outside, "missing.json") : outside;
    fs.mkdirSync(path.dirname(path.join(cwd, link)), { recursive: true });
    fs.symlinkSync(target, path.join(cwd, link));
    const { code, err } = await run(new FakeGitHub(), YES, { cwd });
    assert.equal(code, 1);
    assert.match(err, /is a link to [^]*Nothing was changed/);
    assert.deepEqual(fs.readdirSync(outside), ["thesis.txt"]);
  }
});

test("checks new logins on GitHub", async (t) => {
  for (const member of ["nobody", "acme"]) {
    const cwd = tempDir(t);
    assert.match((await run(new FakeGitHub(), ["init", "--yes", "--member", member], { cwd })).err, /no person called/);
    assert.deepEqual(snapshot(cwd), {});
  }
});

test("explains when it can't write, and carries on when run again", async (t) => {
  const github = new FakeGitHub(), cwd = tempDir(t);
  file(cwd, ".claude/skills", "a file where a folder should be");
  assert.match((await run(github, YES, { cwd })).err, /skills isn't a folder\. Nothing was changed/);
  fs.rmSync(path.join(cwd, ".claude/skills"));
  if (process.platform !== "win32" && process.getuid() !== 0) {
    fs.mkdirSync(path.join(cwd, ".claude/skills"), { mode: 0o555 });
    assert.match((await run(github, YES, { cwd })).err, /Couldn't write \.claude\/skills[^]*EACCES[^]*run init again/);
    fs.chmodSync(path.join(cwd, ".claude/skills"), 0o755);
  }
  assert.equal((await run(github, YES, { cwd })).code, 0);
  assert.match((await run(github, YES, { cwd })).out, /Already set up/);
});

test("warns when git ignores the files", async (t) => {
  assert.match((await run(new FakeGitHub(), YES, { cwd: tempDir(t), ignored: [".claude/settings.json"] })).out, /git ignores \.claude\/settings\.json/);
});

test("rejects bad members", async (t) => {
  for (const member of ["not a login", "a=\u001b[31m", "=x"]) assert.equal((await run(new FakeGitHub(), ["init", "--yes", "--member", member], { cwd: tempDir(t) })).code, 1);
});

test("--plugin adds only the team list and the label", async (t) => {
  const github = new FakeGitHub();
  github.labels = [];
  const cwd = tempDir(t);
  const { code, out } = await run(github, [...YES, "--plugin"], { cwd });
  assert.equal(code, 0);
  assert.match(out, /commit this and merge it into main:\n\n {2}git add \.teammate-inbox\.json\n/);
  assert.deepEqual(fs.readdirSync(cwd).sort(), [".git", ".teammate-inbox.json"]);
  assert.deepEqual(github.labels, ["for-agent"]);
  assert.match((await run(github, ["init", "--plugin", "--yes"], { cwd })).out, /Already set up/);
});

test("skills only pre-approve commands that can't post the agent's own words", () => {
  const skills = fs.readdirSync(path.join(PACKAGE, "skills"));
  assert.deepEqual(skills.sort(), ["check-status", "complete-tasks", "send-task", "setup"]);
  const approved = skills.flatMap((name) => read(PACKAGE, `skills/${name}/SKILL.md`).match(/^allowed-tools: (.*)$/m)?.[1].split(", ") ?? []);
  assert.deepEqual(approved.map((rule) => rule.replace('Bash(node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" ', "").slice(0, -1)).sort(), ["list", "started *", "status", "status --all"]);
});
