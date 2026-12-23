import { guessLabel } from "../config.mjs";
import { ALWAYS, openInbox } from "../github.mjs";
import { daysBefore, markSeen, newSince } from "../seen.mjs";
import { editedNote, ignoredLine, people, titleOf, toJson } from "../show.mjs";
import { toTasks, updatesSince } from "../tasks.mjs";
import { quote, when } from "../text.mjs";

/** @type {import("../main.mjs").Command} */
export function status({ gh, git, cwd, print, now }, { values }) {
  const weekAgo = daysBefore(now(), 7);
  const { since, first } = newSince(git, now());
  const { repo, config, me, open, closed } = openInbox(gh, { guess: guessLabel(cwd), closedSince: values.all ? ALWAYS : [weekAgo, since].sort()[0] });
  const { tasks: loaded, ignoredIssues } = toTasks(config, [...open, ...closed]);
  const tasks = loaded.filter((t) => values.all || t.open || (t.closedAt ?? "") >= weekAgo);
  const ignoredComments = tasks.reduce((n, t) => n + t.ignoredComments, 0);
  // News comes from every loaded task, so a report on a task closed long ago still shows once.
  const news = updatesSince(loaded, since);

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
  const sinceText = first ? "3 days ago (this is your first check here)" : `your last check (newest seen: ${when(since)})`;
  print(news.length ? `\nNew since ${sinceText}:` : `\nNothing new since ${sinceText}.`);
  for (const { task, comment } of news) {
    const kind = comment.marker?.type === "report" ? `Report: ${comment.marker.state}` : "Started";
    print(`\n--- #${task.number} ${titleOf(task)}. ${kind}, by ${comment.author.name}, ${when(comment.createdAt)}${editedNote(comment)}\n${quote(comment.body)}`);
  }
  const ignored = ignoredLine(ignoredIssues, ignoredComments);
  if (ignored) print(`\n${ignored}`);
  markSeen(git, news.at(-1)?.comment.createdAt ?? since);
}
