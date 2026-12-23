// How tasks look when printed or sent as JSON. All text from GitHub is cleaned here.
import { clean, count, oneLine, when } from "./text.mjs";

/** @typedef {import("./tasks.mjs").Task} Task */

/** @param {Task} task */
export const titleOf = (task) => (task.withheld ? `(title hidden: ${task.withheld})` : `"${oneLine(/** @type {string} */ (task.title))}"`);

/** @param {import("./tasks.mjs").Comment} comment */
export function editedNote(comment) {
  const last = comment.edits.at(-1);
  return last ? ` (edited by ${last.by}, ${when(last.at)})` : "";
}

/** @param {Task} task */
export const people = (task) => task.assignees.map((m) => m.name).join(" and ") || "nobody on the team";

/**
 * @param {number} issues
 * @param {number} comments
 */
export function ignoredLine(issues, comments) {
  const parts = [issues ? count(issues, "issue") : "", comments ? count(comments, "comment") : ""].filter(Boolean);
  return parts.length ? `Ignored ${parts.join(" and ")} written or edited by people outside the team.` : "";
}

/** @param {Task} task */
export const toJson = (task) => ({
  ...task,
  title: task.title === null ? null : oneLine(task.title, 256),
  body: task.body === null ? null : clean(task.body),
  comments: task.comments.map((c) => ({ ...c, body: clean(c.body) })),
});
