import fs from "node:fs";
import path from "node:path";
import { getIssues, open } from "../github.mjs";
import { editedNote, ignoredLine, people, titleOf, toJson } from "../show.mjs";
import { toTasks } from "../tasks.mjs";
import { quote, when } from "../text.mjs";

const DAY = 86_400_000;

/**
 * The time of the newest update already shown, or null on the first check. A damaged file counts as a first check.
 * @param {string} file
 */
function readSeen(file) {
  try {
    const { at } = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : null;
  } catch {
    return null;
  }
}

/** @type {import("../main.mjs").Command} */
export function status({ gh, git, print, now }, { values }) {
  const { repo, config, me } = open(gh);
  const iso = (/** @type {number} */ ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  const weekAgo = iso(now().getTime() - 7 * DAY);
  const seenFile = path.join(git.commonDir(), "teammate-inbox-seen.json");
  const seen = readSeen(seenFile);
  const since = seen ?? iso(now().getTime() - 3 * DAY);
  const { tasks: loaded, ignoredIssues } = toTasks(config, [
    ...getIssues(gh, repo, { label: config.label, state: "OPEN" }),
    ...getIssues(gh, repo, { label: config.label, state: "CLOSED", since: values.all ? undefined : [weekAgo, since].sort()[0] }),
  ]);
  const tasks = loaded.filter((t) => values.all || t.open || (t.closedAt ?? "") >= weekAgo);
  const ignoredComments = tasks.reduce((n, t) => n + t.ignoredComments, 0);

  // News comes from every loaded task, so a report on a task closed long ago still shows once.
  const news = loaded.flatMap((task) => task.comments.filter((c) => c.marker && c.createdAt > since).map((comment) => ({ task, comment })))
    .sort((a, b) => a.comment.createdAt.localeCompare(b.comment.createdAt));

  if (values.json) {
    // JSON is for scripts, so it never marks anything as seen.
    print(JSON.stringify({ repo: repo.fullName, me, since, tasks: tasks.map(toJson),
      new: news.map(({ task, comment }) => ({ number: task.number, url: comment.url })), ignored: { issues: ignoredIssues, comments: ignoredComments } }, null, 2));
    return;
  }

  if (!tasks.length) print(values.all ? "No tasks yet." : "No open tasks, and none closed in the last 7 days.");
  for (const t of tasks) {
    print(`#${t.number} [${t.status}] ${titleOf(t)} for ${people(t)}, from ${t.sender.name}, sent ${when(t.createdAt)}${t.startedAt ? `, started ${when(t.startedAt)}` : ""}  ${t.url}`);
    for (const warning of t.warnings) print(`    WARNING: ${warning}`);
  }
  const sinceText = seen ? `your last check (newest seen: ${when(seen)})` : "3 days ago (this is your first check here)";
  print(news.length ? `\nNew since ${sinceText}:` : `\nNothing new since ${sinceText}.`);
  for (const { task, comment } of news) {
    const kind = comment.marker?.type === "report" ? `Report: ${comment.marker.state}` : "Started";
    print(`\n--- #${task.number} ${titleOf(task)}. ${kind}, by ${comment.author.name}, ${when(comment.createdAt)}${editedNote(comment)}\n${quote(comment.body)}`);
  }
  const ignored = ignoredLine(ignoredIssues, ignoredComments);
  if (ignored) print(`\n${ignored}`);

  // Uses GitHub's own times, so a wrong clock on this computer can't hide a report.
  fs.writeFileSync(seenFile, `${JSON.stringify({ at: news.at(-1)?.comment.createdAt ?? since })}\n`);
}
