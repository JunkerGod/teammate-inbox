# Security

## Reporting a problem

Please don't open a public issue. Use **Report a vulnerability** on this repo's
[Security tab](https://github.com/JunkerGod/teammate-inbox/security/advisories/new), which only the maintainer can see.
Say what you did, what happened and what you expected. You'll get a reply within seven days.

Only the latest version gets security fixes.

## What this protects against

The text of a GitHub issue becomes a prompt for an agent that can edit files and run commands. In a public repo, anyone
on GitHub can write that text. So the main threat is **someone outside the team getting their words in front of a
teammate's agent**. Forging a report comes second.

| Threat | What happens |
| --- | --- |
| A stranger opens an issue or comments on a task | It's left out. Only a count is shown. |
| A stranger posts a "started" or "report" marker | It's ignored |
| A teammate posts a marker on a task that isn't theirs | It's shown as an ordinary comment, and the task's state doesn't change |
| A teammate edits someone else's report | The report no longer counts, and it's shown as edited |
| Someone outside the team, but with write access, edits or renames a task | The title and text are hidden, and `started` refuses to run. This stays true even if a teammate edits it again later. |
| They edit a teammate's comment | The comment is left out and counted |
| A teammate edits another teammate's task | It's shown with a warning, and the skill asks the person before running it |
| A task is edited after it was started | It's shown with a warning |
| An app, a deleted account or an imported account has a teammate's login | It isn't trusted. Only real user accounts are. |
| A pull request adds a stranger to the team list | It does nothing until it's merged, because the list is read from the default branch on GitHub |
| Text holds terminal control codes, invisible characters or text-direction tricks | They're removed. Single zero-width joiners stay, because emoji and some languages need them. |
| A task's text imitates this tool's own headings | Every line of people's text starts with `\| ` |
| A title is written as an instruction | Titles are cut to 100 characters on one line and labelled as text from teammates. The session-start notice never includes a task's text. |
| A title or file name holds shell commands | Programs are run with argument lists, never through a shell |
| A teammate's text holds something GitHub's page doesn't show, such as `<!-- like this -->` | It's shown with a warning, and the skill quotes it to the person and asks before running the task |
| A task, report or reply holds something shaped like a key or token | It isn't sent. The message names the line and the kind of key, never the key. |
| `init` meets a link that leads outside the repo | It stops, and changes nothing |
| A `gh.exe` is planted in the repo on Windows | It isn't used. Only the one on your PATH is. |

If GitHub can't show the whole edit history of some text, it's treated as untrusted. That's also why the tool doesn't run in
Claude Code cloud sessions. They block the only GitHub API that has the edit history.

## What it can't protect against

- **A teammate who means harm, or whose account is taken over.** Everyone in `.teammate-inbox.json` can write prompts for
  your agents. An app that a teammate has allowed to post as them counts as that teammate.
- **Anyone who can push to your default branch.** They can add themselves to the team list, or change the copy of this
  tool in your repo. Protect the branch, and require review for `.teammate-inbox.json` and `.claude/`, for example with
  a CODEOWNERS file.
- **Opening a stranger's branch in Claude Code.** Their branch can hold its own `.claude/settings.json`, with hooks that
  run on your computer. This is true of any repo, with or without this tool. Read a stranger's `.claude` folder before
  you start a session in it.
- **Someone else's repo, if you use the plugin.** The plugin runs in every repo you open, and each repo's own list says who
  counts as a teammate, and under what name. A stranger's repo that lists you can put a title in front of your agent. The
  notice shows logins as well as names, and still nothing runs until you type the command.
- **Teammates who can assign issues.** They can assign a task to themselves, and then mark it started or done.
- **A login that changes hands.** The list holds GitHub logins. If a teammate renames or deletes their account, take them
  off it straight away, because someone else could claim the old name.
- **Labels.** Anyone with triage access can add the label to an ordinary issue that a teammate wrote and assign it,
  which turns it into a task. The words are still the teammate's own.
- **Deleted comments.** If someone with write access deletes a "started" or "report" comment, the task goes back to its
  earlier state.
- **What the agent does with a task.** The skill tells it that the repo's rules win, and to ask before doing anything
  risky. Those are instructions, not a sandbox. Claude Code's own permissions are the real limit, so be careful about
  running tasks with permission checks turned off.
- **Most secrets in tasks and reports.** The check for keys knows common shapes, such as GitHub and AWS keys. It can't
  recognise a password or a private detail. Everyone who can read the repo can read its issues.

The tool trusts GitHub, the `gh` program on your PATH, and Node.
