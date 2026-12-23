// Turns raw GitHub issues into tasks, and decides whose words to trust. See docs/protocol.md.
import { mayHide } from "./text.mjs";

/**
 * @typedef {import("./config.mjs").Config} Config
 * @typedef {import("./config.mjs").Member} Member
 * @typedef {import("./github.mjs").Actor} Actor
 * @typedef {import("./github.mjs").RawIssue} RawIssue
 * @typedef {import("./github.mjs").RawComment} RawComment
 * @typedef {"not started" | "running" | "waiting" | "answered" | "done" | "reopened" | "closed"} Status
 * @typedef {{ type: "started" } | { type: "report", state: "done" | "waiting" }} Marker
 * @typedef {{ by: string, login: string, at: string }} Edit
 * @typedef {{ author: Member, createdAt: string, url: string, body: string, marker: Marker | null, edits: Edit[] }} Comment
 * @typedef {{ number: number, url: string, title: string | null, body: string | null, withheld: string | null, open: boolean, status: Status,
 *   sender: Member, assignees: Member[], createdAt: string, closedAt: string | null, startedAt: string | null, edits: Edit[],
 *   warnings: string[], comments: Comment[], ignoredComments: number }} Task
 */

export const STARTED = "<!-- teammate-inbox:started -->";
/** @param {"done" | "waiting"} state */
export const reportMarker = (state) => `<!-- teammate-inbox:report state=${state} -->`;

// Only the very start of a comment counts, so quoting a marker does nothing.
const MARKER = /^<!-- teammate-inbox:(?:(started)|report state=(done|waiting)) -->[^\S\n]*(?:\r?\n|$)/;

/**
 * @param {string} body
 * @returns {Marker | null}
 */
export function readMarker(body) {
  const match = body.match(MARKER);
  if (!match) return null;
  return match[1] ? { type: "started" } : { type: "report", state: /** @type {"done" | "waiting"} */ (match[2]) };
}

/** @param {string} body */
export const withoutMarker = (body) => body.replace(MARKER, "");

/**
 * The team member behind a GitHub account, if there is one. Only real user accounts count: a GitHub App or an
 * imported account can carry the same login as a person.
 * @param {Config} config
 * @param {Actor} actor
 */
export function memberFor(config, actor) {
  return actor?.__typename === "User" ? config.team.get(actor.login.toLowerCase()) ?? null : null;
}

/**
 * @param {Config} config
 * @param {Actor} actor Already checked to be on the team.
 * @param {string} at
 * @returns {Edit}
 */
function toEdit(config, actor, at) {
  const member = /** @type {Member} */ (memberFor(config, actor));
  return { by: member.name, login: member.login, at };
}

/**
 * Checks everyone who ever edited a piece of text. An outsider's edit still counts after a teammate edits it again,
 * because their words may still be in there. If GitHub can't show the whole history, the text isn't trusted.
 * @param {Config} config
 * @param {Pick<RawComment, "lastEditedAt" | "editor" | "userContentEdits">} content
 * @returns {{ problem: string | null, edits: Edit[] }}
 */
function checkEdits(config, { lastEditedAt, editor, userContentEdits }) {
  if (!lastEditedAt) return { problem: null, edits: [] };
  if (userContentEdits.pageInfo.hasNextPage) return { problem: "edited too many times to check who changed it", edits: [] };
  const history = [...userContentEdits.nodes].sort((a, b) => a.editedAt.localeCompare(b.editedAt));
  if ([editor, ...history.map((e) => e.editor)].some((actor) => !memberFor(config, actor))) {
    return { problem: "edited by someone outside the team", edits: [] };
  }
  // GitHub lists the original text as the first entry, so it isn't an edit.
  const edits = history.slice(1).map((e) => toEdit(config, e.editor, e.editedAt));
  return { problem: null, edits: edits.length ? edits : [toEdit(config, editor, lastEditedAt)] };
}

/**
 * @param {Config} config
 * @param {RawIssue} issue
 * @returns {Task | null} Null when the author isn't on the team.
 */
export function toTask(config, issue) {
  const sender = memberFor(config, issue.author);
  if (!sender) return null;

  /** @type {Comment[]} */
  const comments = [];
  for (const raw of issue.comments.nodes) {
    const author = memberFor(config, raw.author);
    const { problem, edits } = checkEdits(config, raw);
    if (author && !problem) comments.push({ author, createdAt: raw.createdAt, url: raw.url, body: withoutMarker(raw.body), marker: readMarker(raw.body), edits });
  }

  const assignees = issue.assignees.nodes.map((a) => config.team.get(a.login.toLowerCase())).filter((m) => m !== undefined);
  // Only the person the task is for can say it started or finished, and only in words nobody else has changed.
  for (const c of comments) if (!assignees.includes(c.author) || c.edits.some((e) => e.login !== c.author.login)) c.marker = null;
  const marked = comments.filter((c) => c.marker).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const newest = marked.at(-1);
  // The question came from whoever posted the report, so their own later comments don't answer it. Unless they sent the task to themselves.
  const answered = comments.some((c) => newest && c.createdAt > newest.createdAt && (c.author !== newest.author || c.author === sender));
  const startedAt = marked.find((c) => c.marker?.type === "started")?.createdAt ?? null;
  const open = issue.state === "OPEN";

  const body = checkEdits(config, issue);
  const renames = issue.timelineItems;
  let withheld = body.problem;
  if (!withheld && renames.nodes.some((r) => !memberFor(config, r.actor))) withheld = "renamed by someone outside the team";
  if (!withheld && renames.pageInfo.hasNextPage) withheld = "renamed too many times to check who changed it";

  const edits = withheld ? [] : [...body.edits, ...renames.nodes.map((r) => toEdit(config, r.actor, r.createdAt))].sort((a, b) => a.at.localeCompare(b.at));
  /** @type {string[]} */
  const warnings = [];
  const others = [...new Set(edits.filter((e) => e.login !== sender.login).map((e) => e.by))];
  if (others.length) warnings.push(`Edited by ${others.join(" and ")}, not only by ${sender.name} who sent it.`);
  if (startedAt && edits.some((e) => e.at > startedAt)) warnings.push("Edited after it was started, so it may not say what it said then.");
  if (!withheld && mayHide(issue.body)) warnings.push("The task may hold text that GitHub's page doesn't show, such as an HTML comment.");
  for (const name of new Set(comments.filter((c) => mayHide(c.body)).map((c) => c.author.name))) warnings.push(`A comment by ${name} may hold text that GitHub's page doesn't show, such as an HTML comment.`);

  return {
    number: issue.number, url: issue.url, title: withheld ? null : issue.title, body: withheld ? null : issue.body, withheld, open,
    status: statusOf(open, newest?.marker ?? null, answered), sender, assignees, createdAt: issue.createdAt, closedAt: issue.closedAt, startedAt,
    edits, warnings, comments, ignoredComments: issue.comments.nodes.length - comments.length,
  };
}

/**
 * The newest marker decides.
 * @param {boolean} open
 * @param {Marker | null} last
 * @param {boolean} answered
 * @returns {Status}
 */
function statusOf(open, last, answered) {
  const finished = last?.type === "report" && last.state === "done";
  if (!open) return finished ? "done" : "closed";
  if (!last) return "not started";
  if (last.type === "started") return "running";
  if (finished) return "reopened";
  return answered ? "answered" : "waiting";
}

/**
 * @param {Config} config
 * @param {RawIssue[]} issues
 */
export function toTasks(config, issues) {
  const all = issues.map((i) => toTask(config, i));
  const tasks = all.filter((t) => t !== null).sort((a, b) => a.number - b.number);
  return { tasks, ignoredIssues: all.length - tasks.length };
}

/**
 * Every "started" and report newer than a date, oldest first.
 * @param {Task[]} tasks
 * @param {string} since
 */
export const updatesSince = (tasks, since) => tasks.flatMap((task) => task.comments.filter((c) => c.marker && c.createdAt > since).map((comment) => ({ task, comment })))
  .sort((a, b) => a.comment.createdAt.localeCompare(b.comment.createdAt));

/**
 * @param {Task[]} tasks
 * @param {string} since
 */
export const reportsSince = (tasks, since) => updatesSince(tasks, since).filter(({ comment }) => comment.marker?.type === "report");

/**
 * @param {Task} task
 * @param {Member} member
 */
export const isFor = (task, member) => task.assignees.includes(member);
