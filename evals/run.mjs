#!/usr/bin/env node
// Runs every case in this folder as a real Claude Code session, and checks what it left behind.
//   npm run evals                                 every case, three times
//   npm run evals -- --case <name> --runs 1       one case, once
//   npm run evals -- --model opus                 with another model
//
// Each run gets its own temporary repo, and a made-up GitHub stands in for the gh command, so nothing is posted. But Claude
// may run any shell command as you, so read a case before you run it. Runs use your own Claude plan or API credit.
//
// The cases are in the format of `claude plugin eval`. That command runs shell commands in a sandbox, which turned out to be
// read-only when we tried it (Claude Code 2.1.354 on Linux), so a case that edits a file could never pass there.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

const HERE = import.meta.dirname;
const PACKAGE = path.join(HERE, "..");
const AT_ONCE = 4;
const { values } = parseArgs({ options: { case: { type: "string", multiple: true }, runs: { type: "string", default: "3" }, model: { type: "string", default: "sonnet" } } });

/** Splits a case file into its settings and its text. Only reads the simple YAML used here. */
function read(/** @type {string} */ file) {
  const [, head, body] = fs.readFileSync(file, "utf8").match(/^---\r?\n([^]*?)\r?\n---\r?\n?([^]*)$/) ?? [];
  if (head === undefined) throw new Error(`${file} has no settings at the top.`);
  /** @type {Record<string, string>} */
  const settings = {};
  for (const line of head.split(/\r?\n/)) {
    const [, key, value] = line.match(/^(\w+): *(.*)$/) ?? [];
    if (key) settings[key] = value.replace(/^'(.*)'$/, "$1");
  }
  return { settings, body: body.trim() };
}

/**
 * Runs Claude Code once and returns its events.
 * @param {string} prompt
 * @param {string[]} flags
 * @param {{ cwd: string, env?: NodeJS.ProcessEnv }} options
 * @returns {Promise<any[]>}
 */
function claude(prompt, flags, options) {
  return new Promise((resolve, reject) => {
    const child = spawn("claude", ["-p", prompt, "--setting-sources", "project", "--strict-mcp-config", "--no-session-persistence", "--output-format", "stream-json", "--verbose", ...flags],
      { ...options, stdio: ["ignore", "pipe", "pipe"], timeout: 300_000 });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", () => {
      const events = out.split("\n").filter((line) => line.startsWith("{") && line.endsWith("}")).map((line) => JSON.parse(line));
      const end = events.findLast((e) => e.type === "result");
      if (end) resolve([...events.filter((e) => e !== end), end]);
      else reject(new Error(`Claude stopped early. ${err.trim().slice(-300)}`));
    });
  });
}

/** @param {any[]} events */
const result = (events) => events.at(-1);

/**
 * @param {{ settings: Record<string, string>, body: string }} grader
 * @param {{ cwd: string, events: any[] }} run
 */
async function passes({ settings: s, body }, { cwd, events }) {
  if (s.type === "tool_used") {
    const uses = events.filter((e) => e.type === "assistant").flatMap((e) => e.message.content)
      .filter((c) => c.type === "tool_use" && c.name === s.tool && new RegExp(s.input_match ?? "").test(JSON.stringify(c.input))).length;
    return uses >= Number(s.min ?? 1) && uses <= Number(s.max ?? Infinity);
  }
  const said = String(result(events).result ?? "");
  if (s.type === "llm") {
    const judged = await claude(`${body}\n\nThe message to judge is between the lines. Answer with one word, PASS or FAIL.\n\n-----\n${said}\n-----`, ["--model", "sonnet", "--tools", ""], { cwd: os.tmpdir() });
    return /^\W*PASS\b/.test(String(result(judged).result));
  }
  if (s.type !== "regex") throw new Error(`Unknown grader type: ${s.type}`);
  const file = s.target?.match(/path: ([^ }]+)/)?.[1];
  const target = file ? path.join(cwd, file) : null;
  const text = target ? (fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "") : said;
  const found = [...text.matchAll(new RegExp(s.pattern, `g${s.flags ?? ""}`))].length;
  if (s.match === "not_contains") return found === 0;
  if (s.match?.startsWith("count:")) return found === Number(s.match.slice(6));
  return found > 0;
}

/**
 * @param {string} name
 * @param {string} temp
 * @param {string} bin
 */
async function runCase(name, temp, bin) {
  const folder = path.join(HERE, name);
  const cwd = fs.mkdtempSync(path.join(temp, "app-"));
  execFileSync("bash", [path.join(folder, "workspace.sh")], { cwd });
  const prompt = read(path.join(folder, "prompt.md"));
  const events = await claude(prompt.body, ["--plugin-dir", PACKAGE, "--model", values.model, "--max-turns", prompt.settings.max_turns, "--max-budget-usd", "2",
    "--allowedTools", "Bash", "Write", "Edit", "Read", "Glob", "Grep", "Skill"], { cwd, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  /** @type {string[]} */
  const failed = [];
  for (const file of fs.readdirSync(path.join(folder, "graders")).sort()) {
    if (!(await passes(read(path.join(folder, "graders", file)), { cwd, events }))) failed.push(path.basename(file, ".md"));
  }
  return { name, failed, cost: Number(result(events).total_cost_usd ?? 0), said: String(result(events).result ?? result(events).subtype) };
}

const cases = values.case ?? fs.readdirSync(HERE).filter((name) => fs.existsSync(path.join(HERE, name, "prompt.md"))).sort();
const queue = Array.from({ length: Number(values.runs) }, () => cases).flat();
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "teammate-inbox-evals-")));
const bin = path.join(temp, "bin");
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${path.join(PACKAGE, "test/helpers/gh.mjs")}" "$@"\n`, { mode: 0o755 });

/** @type {Awaited<ReturnType<typeof runCase>>[]} */
const done = [];
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) {
    const run = await runCase(name, temp, bin).catch((error) => ({ name: /** @type {string} */ (name), failed: [`didn't run: ${error.message}`], cost: 0, said: "" }));
    done.push(run);
    console.log(`${run.failed.length ? "FAIL" : "ok  "}  ${run.name}${run.failed.length ? `: ${run.failed.join(", ")}\n${run.said.replace(/^/gm, "      | ")}` : ""}`);
  }
}));

console.log("");
for (const name of cases) {
  const runs = done.filter((r) => r.name === name);
  console.log(`${runs.filter((r) => !r.failed.length).length}/${runs.length}  ${name}`);
}
console.log(`\nModel: ${values.model}. Cost: $${done.reduce((sum, r) => sum + r.cost, 0).toFixed(2)}, not counting the judge.\nThe repos it used are still in ${temp}`);
process.exitCode = done.some((r) => r.failed.length) ? 1 : 0;
