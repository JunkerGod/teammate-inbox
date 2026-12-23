// An in-memory GitHub that answers the same gh calls the tool makes, in the shapes GitHub really returns.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UserError } from "../../src/errors.mjs";
import { main } from "../../src/main.mjs";
import { STARTED, reportMarker } from "../../src/tasks.mjs";

export const PACKAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const NOW = "2026-03-10T12:00:00Z";
export const CONFIG = { version: 1, label: "for-agent", team: { alex: "Alex", sam: "Sam", kim: "Kim" } };
const PAGE = 2; // small, so ordinary tests go through paging

/** @param {string | null} login */
export const user = (login, type = "User") => (login === null ? null : { __typename: type, login });
const connection = (nodes, hasNextPage = false) => ({ nodes, pageInfo: { hasNextPage } });

/** Someone's text, with an optional list of later edits as [login, time]. */
function content(author, body, createdAt, edits = []) {
  const actor = typeof author === "object" ? author : user(author);
  const editor = (login) => (typeof login === "object" ? login : user(login));
  return {
    author: actor, body, createdAt,
    lastEditedAt: edits.at(-1)?.[1] ?? null,
    editor: edits.length ? editor(edits.at(-1)[0]) : null,
    userContentEdits: connection(edits.length ? [...edits.map(([login, at]) => ({ editedAt: at, editor: editor(login) })).reverse(), { editedAt: createdAt, editor: actor }] : []),
  };
}

export class FakeGitHub {
  constructor({ viewer = "sam", config = CONFIG, isPublic = false } = {}) {
    Object.assign(this, { viewer, isPublic, issues: [], labels: ["for-agent"], calls: [], failOn: null, hasIssues: true, canWrite: true });
    this.configText = config === null ? null : typeof config === "string" ? config : JSON.stringify(config);
    this.clock = Date.parse(NOW);
    this.run = this.run.bind(this);
  }

  issue({ number = this.issues.length + 1, from = "alex", to = ["sam"], title = "Fix the footer", body = "Please fix the footer.", at = "2026-03-10T09:00:00Z",
    edits, renames = [], state = "OPEN", closedAt = null, labels = ["for-agent"] } = {}) {
    const issue = {
      number, title, state, updatedAt: closedAt ?? at, closedAt, url: `https://github.com/team/app/issues/${number}`, ...content(from, body, at, edits),
      labels: { nodes: labels.map((name) => ({ name })) }, assignees: { nodes: to.map((login) => ({ login })) },
      timelineItems: connection(renames.map(([login, createdAt]) => ({ createdAt, actor: user(login) }))), comments: [],
    };
    this.issues.push(issue);
    return issue;
  }

  comment(issue, from, body, at = "2026-03-10T10:00:00Z", edits) {
    issue.comments.push({ url: `${issue.url}#c${issue.comments.length + 1}`, ...content(from, body, at, edits) });
    return issue;
  }

  started(issue, from = "sam", at = "2026-03-10T10:00:00Z") { return this.comment(issue, from, `${STARTED}\n@alex picked up`, at); }
  report(issue, state, from = "sam", at = "2026-03-10T11:00:00Z", text = "Footer fixed.") { return this.comment(issue, from, `${reportMarker(state)}\n${text}`, at); }

  writes() { return this.calls.filter((c) => ["issue", "label"].includes(c.args[0])); }

  run(args, input) {
    this.calls.push({ args, input });
    if (this.failOn?.(args)) throw new UserError("Couldn't reach GitHub.", "Check your connection and try again.");
    if (args[0] === "--version") return "gh version 2.0.0 (test)\n";
    if (args[0] === "api" && args[1] === "user") return `${this.viewer}\n`;
    if (args[0] === "api" && args[1].startsWith("users/")) {
      const login = args[1].slice(6);
      if (login === "nobody") throw new UserError("GitHub said: gh: Not Found (HTTP 404)");
      return JSON.stringify({ login: login.toLowerCase(), type: login === "acme" ? "Organization" : "User" });
    }
    if (args[0] === "api" && args[1] === "graphql") return JSON.stringify({ data: this.query(args) });
    if (args[0] === "label" && args[1] === "create") { this.labels.push(args[2]); return ""; }
    if (args[0] === "issue") return this.write(args, input);
    throw new Error(`The fake doesn't know: gh ${args.join(" ")}`);
  }

  query(args) {
    const vars = Object.fromEntries(args.filter((a, i) => ["-f", "-F"].includes(args[i - 1])).map((a) => [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
    const name = vars.query.match(/^query (\w+)/)[1];
    const page = (all, after, size = PAGE) => {
      const from = after ? Number(after) : 0;
      return { nodes: structuredClone(all.slice(from, from + size)), pageInfo: { hasNextPage: from + size < all.length, endCursor: String(from + size) } };
    };
    const full = (issue) => ({ ...structuredClone(issue), comments: page(issue.comments) });
    const issues = (state, since, after) => {
      const all = this.issues.filter((i) => i.state === state && i.updatedAt >= since && i.labels.nodes.some((l) => l.name === vars.label)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const { nodes, pageInfo } = page(all, after);
      return { nodes: nodes.map(full), pageInfo };
    };
    const viewer = { login: this.viewer };
    const repo = {
      owner: { login: "team" }, name: "app", nameWithOwner: "team/app", isPrivate: !this.isPublic, hasIssuesEnabled: this.hasIssues, viewerPermission: this.canWrite ? "WRITE" : "READ",
      defaultBranchRef: { name: "main" }, object: this.configText === null ? null : { text: this.configText },
    };
    if (["Repo", "Inbox"].includes(name)) assert.deepEqual([vars.owner, vars.name], ["{owner}", "{repo}"]);
    const find = () => this.issues.find((i) => i.number === Number(vars.number));
    switch (name) {
      case "Repo": return { viewer, repository: repo };
      case "Inbox": return { viewer, repository: { ...repo, OPEN: issues("OPEN", ""), ...(vars.closed === "true" ? { CLOSED: issues("CLOSED", vars.since) } : {}) } };
      case "Label": return { repository: { label: this.labels.includes(vars.label) ? { name: vars.label } : null } };
      case "Issues": return { repository: { issues: issues(vars.state, vars.since, vars.after) } };
      case "Issue": {
        if (!find()) throw new UserError(`GitHub said: gh: Could not resolve to an Issue with the number of ${vars.number}.`);
        return { repository: { issue: full(find()) } };
      }
      case "Comments": return { repository: { issue: { comments: page(find().comments, vars.after) } } };
      default: throw new Error(`Unknown query ${name}`);
    }
  }

  write(args, input) {
    const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
    const at = new Date((this.clock += 1000)).toISOString().replace(".000", "");
    const issue = this.issues.find((i) => i.number === Number(args[2]));
    if (args[1] === "create") return `${this.issue({ from: this.viewer, to: [option("assignee")], title: option("title"), body: input, at, labels: [option("label")] }).url}\n`;
    if (args[1] === "comment") this.comment(issue, this.viewer, input, at);
    else if (args[1] === "close") Object.assign(issue, { state: "CLOSED", closedAt: at });
    else throw new Error(`The fake doesn't know: gh ${args.join(" ")}`);
    issue.updatedAt = at;
    return "";
  }
}

/** A throwaway folder with a space in its name. */
export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "teammate inbox "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

/** Runs a command in this process against a fake GitHub. */
export async function run(github, argv, { cwd, ignored = [], entry = main, ...rest }) {
  const out = [], err = [];
  fs.mkdirSync(path.join(cwd, ".git"), { recursive: true });
  const code = await entry(argv, {
    cwd, gh: github, git: { root: () => cwd, commonDir: () => path.join(cwd, ".git"), ignored: () => ignored },
    print: (s) => out.push(s), printError: (s) => err.push(s), now: () => new Date(NOW), ask: null, packageRoot: PACKAGE, nodeVersion: "24.0.0", ...rest,
  });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

export function file(dir, name, text) {
  const target = path.join(dir, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  return name;
}
