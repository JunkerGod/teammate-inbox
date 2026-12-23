import fs from "node:fs";
import path from "node:path";
import { UserError } from "../errors.mjs";
import { open } from "../github.mjs";
import { refuseSecrets } from "../secrets.mjs";
import { oneLine } from "../text.mjs";

export const MAX_BODY = 65_536; // GitHub's limit

/**
 * @param {string} cwd
 * @param {string} file
 */
export function readText(cwd, file) {
  let text;
  try {
    text = fs.readFileSync(path.resolve(cwd, file), "utf8").replace(/^\ufeff/, "").trim();
  } catch (error) {
    throw new UserError(`Couldn't read ${file}: ${/** @type {any} */ (error).code ?? "unknown error"}.`, "Check the path you gave to --file.");
  }
  if (!text) throw new UserError(`${file} is empty.`);
  return text;
}

/** @type {import("../main.mjs").Command} */
export function send({ gh, cwd, print }, { values }) {
  if (!values.to || !values.title || !values.file) throw new UserError('Usage: teammate-inbox send --to <login> --title "..." --file <prompt.md>');
  const title = oneLine(String(values.title), 256);
  if (!title) throw new UserError("The title is empty.");
  const text = readText(cwd, String(values.file));
  refuseSecrets(title, "the title");
  refuseSecrets(text, String(values.file));

  const { repo, config } = open(gh);
  const to = config.team.get(String(values.to).replace(/^@/, "").toLowerCase());
  if (!to) {
    const known = [...config.team.values()].map((m) => `${m.login} (${m.name})`).join(", ");
    throw new UserError(`${oneLine(String(values.to))} isn't in the team.`, `Use one of these logins: ${known}`);
  }
  if (!repo.hasIssues) throw new UserError(`Issues are turned off for ${repo.fullName}.`, "Turn them on in the repo's settings on GitHub.");

  const body = `${text}\n\n---\n*Task for ${to.name}'s agent, sent with teammate-inbox. ${to.name}: type **/complete-tasks** in Claude Code in this repo to run it.*\n`;
  if (body.length > MAX_BODY) throw new UserError(`The task is ${body.length} characters. GitHub allows ${MAX_BODY}.`, "Shorten it, or put the detail in a file in the repo and link to it.");
  if (repo.isPublic) print(`Note: ${repo.fullName} is public, so anyone can read this task.`);

  if (values["dry-run"]) {
    print(`Dry run: nothing was sent.\nWould create an issue in ${repo.fullName}, labelled ${config.label} and assigned to ${to.login}.\n\nTitle: ${title}\n\n${body}`);
    return;
  }
  const url = gh.run(["issue", "create", "--repo", repo.fullName, `--label=${config.label}`, `--assignee=${to.login}`, `--title=${title}`, "--body-file=-"], body);
  print(`Sent to ${to.name}: ${oneLine(url, 300)}`);
}
