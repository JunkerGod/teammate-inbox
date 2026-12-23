import { UserError } from "../errors.mjs";
import { getIssue, open } from "../github.mjs";
import { STARTED, isFor, reportMarker, toTask } from "../tasks.mjs";
import { refuseSecrets } from "../secrets.mjs";
import { oneLine } from "../text.mjs";
import { MAX_BODY, readText } from "./send.mjs";

/** @param {string | undefined} text */
function taskNumber(text) {
  const match = text?.match(/^#?([1-9]\d{0,9})$/);
  if (!match) throw new UserError(text ? `"${oneLine(text)}" isn't a task number.` : "Which task? Give its number, such as 12.");
  return Number(match[1]);
}

/**
 * @param {import("../gh.mjs").Gh} gh
 * @param {number} number
 */
function anyTask(gh, number) {
  const { repo, config, me } = open(gh);
  const issue = getIssue(gh, repo, number);
  if (!issue.labels.nodes.some((l) => l.name.toLowerCase() === config.label.toLowerCase())) throw new UserError(`#${number} isn't a task: it doesn't have the ${config.label} label.`);
  const task = toTask(config, issue);
  if (!task) throw new UserError(`#${number} was written by someone outside the team, so it isn't a task.`);
  return { repo, task, me };
}

/**
 * Loads a task and checks that this person may start it or report on it.
 * @param {import("../gh.mjs").Gh} gh
 * @param {number} number
 */
function myTask(gh, number) {
  const found = anyTask(gh, number);
  if (!isFor(found.task, found.me)) throw new UserError(`#${number} isn't assigned to you.`, "Only the person a task is assigned to can start it or report on it. To say something on it, use: reply");
  return found;
}

/**
 * @param {string} cwd
 * @param {string} file
 */
function readPost(cwd, file) {
  const text = readText(cwd, file);
  refuseSecrets(text, file);
  return text;
}

/**
 * @param {import("../main.mjs").Context} context
 * @param {{ repo: import("../github.mjs").Repo, number: number, body: string, dryRun: boolean, alsoCloses?: boolean }} post
 */
function comment({ gh, print }, { repo, number, body, dryRun, alsoCloses }) {
  if (body.length > MAX_BODY) throw new UserError(`That's ${body.length} characters. GitHub allows ${MAX_BODY}.`, "Shorten it.");
  if (dryRun) print(`Dry run: nothing was posted.\nWould comment on #${number}${alsoCloses ? " and close it" : ""}:\n\n${body}`);
  else gh.run(["issue", "comment", String(number), "--repo", repo.fullName, "--body-file=-"], body);
}

/** @type {import("../main.mjs").Command} */
export function started(context, { values, positionals }) {
  const number = taskNumber(positionals[0]);
  const { repo, task, me } = myTask(context.gh, number);
  if (task.withheld) throw new UserError(`#${number} was ${task.withheld}, so it isn't safe to run.`, `Ask ${task.sender.name} to send it again.`);
  if (!task.open) throw new UserError(`#${number} is closed.`, "Reopen it on GitHub first if it still needs doing.");
  if (task.status === "running") {
    context.print(`#${number} was already started. Nothing was posted.`);
    return;
  }
  const dryRun = Boolean(values["dry-run"]);
  comment(context, { repo, number, dryRun, body: `${STARTED}\n@${task.sender.login} ${me.name}'s agent has picked this up and is starting now.\n` });
  if (!dryRun) context.print(`Told ${task.sender.name} that #${number} has started.`);
}

/** @type {import("../main.mjs").Command} */
export function report(context, { values, positionals }) {
  const { state, file } = values;
  if (!positionals[0] || (state !== "done" && state !== "waiting") || !file) throw new UserError("Usage: teammate-inbox report <number> --state done|waiting --file <report.md>");
  const number = taskNumber(positionals[0]);
  const text = readPost(context.cwd, String(file));
  const { repo, task, me } = myTask(context.gh, number);
  const dryRun = Boolean(values["dry-run"]);
  const closes = state === "done" && task.open;
  const headline = state === "done" ? "finished" : "stopped for now, waiting on something";
  comment(context, { repo, number, dryRun, alsoCloses: closes, body: `${reportMarker(state)}\n@${task.sender.login} **${me.name}'s agent: ${headline}.**\n\n${text}\n` });
  if (dryRun) return;
  if (closes) {
    try {
      context.gh.run(["issue", "close", String(number), "--repo", repo.fullName]);
    } catch (error) {
      throw new UserError(`The report was posted, but #${number} couldn't be closed. ${/** @type {Error} */ (error).message}`, "Close it on GitHub. Don't send the report again.");
    }
  }
  context.print(`Sent the ${state} report on #${number} to ${task.sender.name}${closes ? ", and closed the task" : ""}.`);
}

/**
 * Answers a question or adds to a task. Anyone on the team can, so it has no marker and can't change who's trusted.
 * @type {import("../main.mjs").Command}
 */
export function reply(context, { values, positionals }) {
  if (!positionals[0] || !values.file) throw new UserError("Usage: teammate-inbox reply <number> --file <reply.md>");
  const number = taskNumber(positionals[0]);
  const text = readPost(context.cwd, String(values.file));
  const { repo, task, me } = anyTask(context.gh, number);
  if (!task.open) throw new UserError(`#${number} is closed, so nobody would act on a reply.`, `If there's more to do, reopen it first with: gh issue reopen ${number}`);
  const others = [...new Set([...task.assignees, task.sender])].filter((m) => m !== me);
  const dryRun = Boolean(values["dry-run"]);
  comment(context, { repo, number, dryRun, body: `${[...others.map((m) => `@${m.login}`), `**${me.name} replied:**`].join(" ")}\n\n${text}\n` });
  if (!dryRun) context.print(`Sent your reply on #${number}${others.length ? ` to ${others.map((m) => m.name).join(" and ")}` : ""}.`);
}
