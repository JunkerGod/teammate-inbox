import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { main } from "../src/main.mjs";
import { CONFIG, FakeGitHub, file, run, tempDir } from "./helpers/fake.mjs";

test("send creates a labelled, assigned issue, and passes odd titles through untouched", async (t) => {
  const github = new FakeGitHub({ viewer: "alex" });
  const cwd = tempDir(t);
  const { code, out } = await run(github, ["send", "--to", "@SAM", "--title", 'Fix $(whoami) `x` "y"; rm -rf', "--file", file(cwd, "my prompt.md", "\ufeffDo it.\n")], { cwd });
  assert.equal(code, 0);
  assert.match(out, /Sent to Sam: https:\/\/github.com\/team\/app\/issues\/1/);
  const [{ args, input }] = github.writes();
  assert.deepEqual(args, ["issue", "create", "--repo", "team/app", "--label=for-agent", "--assignee=sam", '--title=Fix $(whoami) `x` "y"; rm -rf', "--body-file=-"]);
  assert.match(input, /^Do it\.\n\n---\n\*Task for Sam's agent/);
  assert.match((await run(Object.assign(github, { viewer: "sam" }), ["list"], { cwd })).out, /Task #1 \[not started\]/);
});

test("send explains mistakes and sends nothing", async (t) => {
  const github = new FakeGitHub({ viewer: "alex" });
  const cwd = tempDir(t);
  file(cwd, "ok.md", "Do it."); file(cwd, "empty.md", " \n"); file(cwd, "long.md", "x".repeat(70_000));
  for (const [args, pattern] of [
    [["--to", "sam", "--title", "x"], /Usage/], [["--to", "mallory", "--title", "x", "--file", "ok.md"], /isn't in the team[^]*sam \(Sam\)/],
    [["--to", "sam", "--title", "x", "--file", "none.md"], /ENOENT/], [["--to", "sam", "--title", "x", "--file", "empty.md"], /is empty/],
    [["--to", "sam", "--title", "\n", "--file", "ok.md"], /title is empty/], [["--to", "sam", "--title", "x", "--file", "long.md"], /GitHub allows 65536/],
    [["--to", "sam", "--title", "two", "words", "--file", "ok.md"], /Didn't expect "words"/], [["--nope"], /nope/],
  ]) {
    const { code, err } = await run(github, ["send", ...args], { cwd });
    assert.equal(code, 1);
    assert.match(err, pattern);
  }
  assert.equal(github.writes().length, 0);
});

test("dry runs write nothing", async (t) => {
  const github = new FakeGitHub({ isPublic: true });
  github.issue();
  const cwd = tempDir(t);
  file(cwd, "a.md", "Some text");
  for (const argv of [["send", "--to", "kim", "--title", "T", "--file", "a.md"], ["started", "1"], ["report", "1", "--state", "done", "--file", "a.md"], ["init"]]) {
    const { code, out, err } = await run(github, [...argv, "--dry-run", ...(argv[0] === "init" ? ["--member", "kim=Kim"] : [])], { cwd });
    assert.equal(code, 0, err);
    assert.match(out, /Dry run: nothing was/);
  }
  assert.equal(github.writes().length, 0);
  assert.deepEqual(fs.readdirSync(cwd).sort(), [".git", "a.md"]);
});

test("sending to a public repo says so", async (t) => {
  const cwd = tempDir(t);
  assert.match((await run(new FakeGitHub({ isPublic: true }), ["send", "--to", "kim", "--title", "T", "--file", file(cwd, "a.md", "x")], { cwd })).out, /is public, so anyone can read/);
});

test("a task goes from sent to started to waiting to done", async (t) => {
  const github = new FakeGitHub();
  github.issue();
  const cwd = tempDir(t);
  file(cwd, "r.md", "Footer fixed.");
  const state = async () => (await run(github, ["status", "--json"], { cwd })).out.match(/"status": "([^"]+)"/)[1];
  assert.equal(await state(), "not started");
  assert.match((await run(github, ["started", "#1"], { cwd })).out, /Told Alex/);
  assert.equal(await state(), "running");
  assert.match((await run(github, ["started", "1"], { cwd })).out, /already started/);
  assert.equal(github.issues[0].comments.length, 1);
  await run(github, ["report", "1", "--state", "waiting", "--file", "r.md"], { cwd });
  assert.equal(await state(), "waiting");
  assert.equal(github.issues[0].state, "OPEN");
  assert.match((await run(github, ["report", "1", "--state", "done", "--file", "r.md"], { cwd })).out, /closed the task/);
  assert.equal(await state(), "done");
  github.issues[0].state = "OPEN";
  assert.equal(await state(), "reopened");
  await run(github, ["started", "1"], { cwd });
  assert.equal(await state(), "running");
  assert.match(github.issues[0].comments[0].body, /^<!-- teammate-inbox:started -->\n@alex Sam's agent/);
});

test("closing by hand is closed, not done", async (t) => {
  const github = new FakeGitHub();
  github.issue({ state: "CLOSED", closedAt: "2026-03-10T10:00:00Z" });
  assert.match((await run(github, ["status"], { cwd: tempDir(t) })).out, /\[closed\]/);
});

test("started and report refuse anything that isn't your open task", async (t) => {
  const github = new FakeGitHub();
  github.issue({ to: ["kim"] }); github.issue({ labels: ["bug"] }); github.issue({ from: "mallory" }); github.issue({ state: "CLOSED", closedAt: NOW_ });
  const cwd = tempDir(t);
  file(cwd, "r.md", "x");
  for (const [n, pattern] of [["1", /isn't assigned to you/], ["2", /doesn't have the for-agent label/], ["3", /outside the team/], ["4", /is closed/], ["99", /no issue #99/], ["1;ls", /isn't a task number/], ["", /Which task|isn't a task/]]) {
    const { code, err } = await run(github, ["started", n], { cwd });
    assert.equal(code, 1);
    assert.match(err, pattern);
  }
  assert.match((await run(github, ["report", "1", "--state", "done", "--file", "r.md"], { cwd })).err, /isn't assigned to you/);
  assert.match((await run(github, ["report", "1", "--state", "finished", "--file", "r.md"], { cwd })).err, /Usage/);
  assert.equal(github.writes().length, 0);
});
const NOW_ = "2026-03-10T10:00:00Z";

test("says so when the report was posted but the task couldn't be closed", async (t) => {
  const github = new FakeGitHub();
  github.issue();
  github.failOn = (args) => args[1] === "close";
  const cwd = tempDir(t);
  const { code, err } = await run(github, ["report", "1", "--state", "done", "--file", file(cwd, "r.md", "x")], { cwd });
  assert.equal(code, 1);
  assert.match(err, /report was posted, but #1 couldn't be closed[^]*Don't send the report again/);
});

test("list shows only your open tasks, oldest first, with every page of comments", async (t) => {
  const github = new FakeGitHub();
  for (let i = 0; i < 5; i++) github.issue({ title: `Task ${i}` });
  github.issue({ to: ["kim"], title: "Not yours" });
  github.issue({ state: "CLOSED", title: "Old", closedAt: NOW_ });
  for (let i = 0; i < 7; i++) github.comment(github.issues[0], "alex", `note ${i}`);
  const { out } = await run(github, ["list"], { cwd: tempDir(t) });
  assert.deepEqual(out.match(/Task #\d/g), ["Task #1", "Task #2", "Task #3", "Task #4", "Task #5"]);
  assert.equal(out.match(/\| note/g).length, 7);
  assert.doesNotMatch(out, /Not yours|Old/);
  const json = JSON.parse((await run(github, ["list", "--json"], { cwd: tempDir(t) })).out);
  assert.equal(json.tasks[0].comments.length, 7);
});

test("status shows each report once, and --json doesn't mark it as seen", async (t) => {
  const github = new FakeGitHub({ viewer: "alex" });
  const cwd = tempDir(t);
  github.report(github.issue(), "waiting");
  assert.equal(JSON.parse((await run(github, ["status", "--json"], { cwd })).out).new.length, 1);
  assert.match((await run(github, ["status"], { cwd })).out, /New since[^]*Footer fixed/);
  assert.match((await run(github, ["status"], { cwd })).out, /Nothing new since your last check/);
  github.report(github.issues[0], "done", "sam", "2026-03-10T11:00:01Z", "Second report");
  const third = (await run(github, ["status"], { cwd })).out;
  assert.match(third, /Second report/);
  assert.doesNotMatch(third, /Footer fixed/);
  file(cwd, ".git/teammate-inbox-seen.json", "{broken");
  assert.equal((await run(github, ["status"], { cwd })).code, 0);
});

test("status leaves out tasks closed over a week ago unless asked for all", async (t) => {
  const github = new FakeGitHub();
  github.issue({ title: "Ancient", state: "CLOSED", closedAt: "2026-01-01T00:00:00Z" });
  github.issue({ title: "Recent", state: "CLOSED", closedAt: "2026-03-09T00:00:00Z" });
  const cwd = tempDir(t);
  assert.doesNotMatch((await run(github, ["status"], { cwd })).out, /Ancient/);
  assert.match((await run(github, ["status", "--all"], { cwd })).out, /Ancient[^]*Recent/);
});

test("the hook tells the person and the agent, without the task's text", async (t) => {
  const github = new FakeGitHub();
  const cwd = tempDir(t);
  file(cwd, ".teammate-inbox.json", JSON.stringify(CONFIG));
  assert.equal((await run(github, ["hook"], { cwd })).out, "");
  github.issue({ body: "SECRET BODY" });
  github.comment(github.started(github.issue({ title: "x".repeat(400) })), "alex", "SECRET COMMENT");
  const { out } = await run(github, ["hook"], { cwd });
  const parsed = JSON.parse(out);
  assert.equal(parsed.systemMessage, "teammate-inbox: 2 open tasks for you, 1 not started. Type /complete-tasks to run them.");
  assert.match(parsed.hookSpecificOutput.additionalContext, /#1 \[not started\] from Alex \(alex\): "Fix the footer"\n- #2 \[running\]/);
  assert.doesNotMatch(out, /SECRET|x{101}/);
  for (let i = 0; i < 20; i++) github.issue();
  assert.match((await run(github, ["hook"], { cwd })).out, /and 12 more/);
  assert.match((await run(github, ["hook", "--plugin"], { cwd })).out, /teammate-inbox:complete-tasks/);
});

test("the hook stays silent, with exit code 0, whatever goes wrong", async (t) => {
  const cwd = tempDir(t);
  const github = new FakeGitHub();
  github.issue();
  const quiet = async (g, argv = ["hook"]) => assert.deepEqual(await run(g, argv, { cwd }), { code: 0, out: "", err: "" });
  await quiet(github); // no config here, so it doesn't even call GitHub
  assert.equal(github.calls.length, 0);
  file(cwd, ".teammate-inbox.json", "{}");
  github.failOn = () => true;
  await quiet(github);
  await quiet({ run: () => { throw new TypeError("anything"); } });
  await quiet(github, ["hook", "--unknown"]);
  await quiet(Object.assign(new FakeGitHub({ viewer: "mallory" }), {}));
  await quiet(new FakeGitHub({ config: "{broken" }));
});

test("a stranger's flood of comments can't slow the hook or fake a state", async (t) => {
  const github = new FakeGitHub();
  const cwd = tempDir(t);
  file(cwd, ".teammate-inbox.json", JSON.stringify(CONFIG));
  const issue = github.issue();
  for (let i = 0; i < 50; i++) github.comment(issue, "mallory", "EVIL");
  const { out } = await run(github, ["hook"], { cwd });
  assert.match(out, /1 open task for you\. Type[^]*state not checked, it has many comments/);
  assert.equal(github.calls.length, 3);
});

test("a report on a task closed long ago still shows once", async (t) => {
  const github = new FakeGitHub({ viewer: "alex" });
  const cwd = tempDir(t);
  file(cwd, ".git/teammate-inbox-seen.json", '{"at":"2026-02-01T00:00:00Z"}');
  github.report(github.issue({ title: "Old", state: "CLOSED", closedAt: "2026-02-20T00:00:00Z" }), "done", "sam", "2026-02-20T00:00:00Z", "Old report");
  github.report(github.issue({ title: "New" }), "waiting");
  assert.match((await run(github, ["status"], { cwd })).out, /New since[^]*Old report[^]*Footer fixed/);
  assert.match((await run(github, ["status"], { cwd })).out, /Nothing new/);
});

test("the plugin's hook is silent when init already added one", async (t) => {
  const github = new FakeGitHub();
  github.issue();
  const cwd = tempDir(t);
  assert.equal((await run(github, ["init", "--yes", "--member", "alex=Alex"], { cwd })).code, 0);
  assert.equal((await run(github, ["hook", "--plugin"], { cwd })).out, "");
  assert.notEqual((await run(github, ["hook"], { cwd })).out, "");
  // Claude Code doesn't run the repo's own hook from a subfolder, so there the plugin must speak.
  fs.mkdirSync(path.join(cwd, "sub"));
  const sub = await main(["hook", "--plugin"], { cwd: path.join(cwd, "sub"), gh: github, print: (s) => assert.match(s, /1 open task/) });
  assert.equal(sub, 0);
});

test("someone who isn't on the team is told how to join", async (t) => {
  const { code, err } = await run(new FakeGitHub({ viewer: "mallory" }), ["list"], { cwd: tempDir(t) });
  assert.equal(code, 1);
  assert.match(err, /signed in as mallory, who isn't in the team[^]*Ask a teammate/);
});

test("doctor passes on a good setup and explains a bad one", async (t) => {
  const github = new FakeGitHub();
  const cwd = tempDir(t);
  await run(github, ["init", "--yes", "--member", "alex=Alex"], { cwd });
  github.configText = fs.readFileSync(path.join(cwd, ".teammate-inbox.json"), "utf8");
  const good = await run(github, ["doctor"], { cwd });
  assert.equal(good.code, 0, good.out);
  assert.match(good.out, /All good/);

  Object.assign(github, { labels: [], configText: null });
  const bad = await run(github, ["doctor"], { cwd, nodeVersion: "20.1.0" });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /FAIL {2}Node[^]*Fix: Install Node 22[^]*FAIL {2}Config[^]*Fix:/);
  Object.assign(github, { configText: JSON.stringify(CONFIG), canWrite: false });
  assert.match((await run(github, ["doctor"], { cwd })).out, /FAIL {2}Repo access[^]*triage or write/);
  Object.assign(github, { canWrite: true });
  assert.match((await run(github, ["doctor"], { cwd })).out, /FAIL {2}Label[^]*Fix: Run: gh label create "for-agent"/);
  github.failOn = () => true;
  assert.match((await run(github, ["doctor"], { cwd })).out, /FAIL {2}GitHub CLI[^]*skip {2}Signed in/);
});

test("help, version and unknown commands", async (t) => {
  const cwd = tempDir(t);
  const github = new FakeGitHub();
  assert.match((await run(github, [], { cwd })).out, /send --to/);
  assert.match((await run(github, ["list", "--help"], { cwd })).out, /send --to/);
  assert.match((await run(github, ["--version"], { cwd })).out, /^\d+\.\d+\.\d+$/);
  assert.match((await run(github, ["constructor"], { cwd })).err, /There's no "constructor" command/);
});
