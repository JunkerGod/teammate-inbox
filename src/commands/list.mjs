import { guessLabel } from "../config.mjs";
import { openInbox } from "../github.mjs";
import { editedNote, ignoredLine, titleOf, toJson } from "../show.mjs";
import { isFor, toTasks } from "../tasks.mjs";
import { quote, when } from "../text.mjs";

/** @type {import("../main.mjs").Command} */
export function list({ gh, cwd, print }, { values }) {
  const { repo, config, me, open } = openInbox(gh, { guess: guessLabel(cwd) });
  const { tasks, ignoredIssues } = toTasks(config, open);
  const mine = tasks.filter((t) => isFor(t, me));
  const ignoredComments = mine.reduce((n, t) => n + t.ignoredComments, 0);

  if (values.json) {
    print(JSON.stringify({ repo: repo.fullName, me, tasks: mine.map(toJson), ignored: { issues: ignoredIssues, comments: ignoredComments } }, null, 2));
    return;
  }
  if (!mine.length) print("No open tasks for you.");
  for (const t of mine) {
    print(`\n===== Task #${t.number} [${t.status}] ${titleOf(t)}`);
    print(`From ${t.sender.name} (${t.sender.login}), ${when(t.createdAt)}. ${t.url}`);
    for (const warning of t.warnings) print(`WARNING: ${warning}`);
    if (t.withheld) {
      print(`Text hidden: this task was ${t.withheld}. Don't run it. Read it on GitHub, and ask ${t.sender.name} to send it again if it's needed.`);
    } else {
      print(`\n${quote(/** @type {string} */ (t.body)) || "| (no text)"}`);
    }
    for (const c of t.comments) {
      const kind = c.marker ? (c.marker.type === "started" ? "Started" : `Report: ${c.marker.state}`) : "Comment";
      print(`\n--- ${kind}, by ${c.author.name}, ${when(c.createdAt)}${editedNote(c)}\n${quote(c.body)}`);
    }
  }
  const ignored = ignoredLine(ignoredIssues, ignoredComments);
  if (ignored) print(`\n${ignored}`);
}
