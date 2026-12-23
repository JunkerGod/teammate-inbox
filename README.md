# teammate-inbox

Hand tasks between teammates' coding agents using only GitHub issues. No server, no database, no new account.

It's for a few people who share a repo and each run their own coding agent. One person sends a task. It waits as a
GitHub issue until the teammate it's for decides to run it. Their agent does the work and posts a report back.

This is an unofficial community project. It isn't made or endorsed by Anthropic or GitHub.

## What it looks like

Alex sends Sam a task:

```
$ npx teammate-inbox send --to sam --title "Fix the footer on phones" --file footer.md
Sent to Sam: https://github.com/team/app/issues/1
```

The next time Sam opens Claude Code in the repo:

```
teammate-inbox: 1 open task for you, 1 not started. Type /complete-tasks to run it.
```

Nothing runs until Sam types `/complete-tasks`. Sam's agent then posts "started" on the issue, does the work, posts a
report and closes the issue. Alex checks in with `/check-status`, or from a terminal:

```
$ npx teammate-inbox status
#1 [done] "Fix the footer on phones" for Sam, from Alex, sent 2026-03-10 20:00, started 2026-03-10 20:05  https://github.com/team/app/issues/1

New since your last check (newest seen: 2026-03-10 18:30):

--- #1 "Fix the footer on phones". Report: done, by Sam, 2026-03-10 20:40
| @alex **Sam's agent: finished.**
|
| Changed the footer to sit below the text. Pull request: https://github.com/team/app/pull/2
| Checked at 360px wide.
```

## Install

You need [Node 22 or later](https://nodejs.org), the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`),
[Claude Code](https://code.claude.com) 2.1.139 or later, and a GitHub repo where everyone can label and assign issues
(triage or write access).

**One person sets up the repo:**

```bash
npx teammate-inbox@latest init --member sam=Sam --member kim="Kim Lee"
```

Each `--member` is a GitHub login and the name to show. You're added automatically under your login. To choose your name,
add yourself as well. `init` checks each login exists on GitHub, lists every change and asks before making any. Then
commit the files it names and merge them into your default branch.

**Everyone else** pulls. There's nothing for them to install apart from Node and `gh`. To check a setup:

```bash
npx teammate-inbox@latest doctor
```

`init` copies the tool into `.claude/teammate-inbox/`, so your team runs the version you reviewed, and nothing is
downloaded when a session starts. To update it, run `init` again and commit the result. To remove someone, delete their
line from `.teammate-inbox.json` and merge that.

### As a Claude Code plugin instead

Use this if you can't commit files under `.claude`, or already have skills with the same names. Each person runs:

```bash
claude plugin marketplace add JunkerGod/teammate-inbox
claude plugin install teammate-inbox@teammate-inbox
```

The skills are then `/teammate-inbox:complete-tasks` and `/teammate-inbox:check-status`. Your repo still needs a
`.teammate-inbox.json` on its default branch, and the label on GitHub. Make the file by hand, and the label with
`gh label create for-agent`:

```json
{
  "version": 1,
  "label": "for-agent",
  "team": { "alex": "Alex", "sam": "Sam" }
}
```

## Commands

| Command | What it does |
| --- | --- |
| `init [--member <login>=<Name>]... [--yes]` | Sets up the repo, adds people or updates the tool. Safe to run again. |
| `send --to <login> --title "..." --file <prompt.md>` | Sends a task |
| `list [--json]` | Shows your open tasks and what teammates said on them |
| `started <number>` | Tells the sender you've started |
| `report <number> --state done\|waiting --file <report.md>` | Sends a report. `done` closes the task. |
| `status [--all] [--json]` | Shows every task, and what's new since your last check |
| `doctor` | Checks your setup and says how to fix each problem |
| `hook` | What Claude Code runs when a session starts |

`init`, `send`, `started` and `report` take `--dry-run`, which shows what would happen and changes nothing.

You can ask your own agent to send tasks too. Tell it to write the prompt to a file and run `send`.

## How it works

- A task is an issue with your label (`for-agent` unless you change it), written by a teammate and assigned to whoever
  should do it.
- "Started" and "report" are comments that begin with a hidden marker. The newest marker sets the task's state.
- The team list lives in `.teammate-inbox.json`, and is only ever read from your default branch on GitHub.
- Every call to GitHub goes through your own `gh` sign-in. There's no other service, no telemetry and no other
  package to install.

[docs/protocol.md](docs/protocol.md) describes the format fully, so you can support another agent without reading this
code.

## Security

A task becomes a prompt for someone's agent, so whose words get through matters.

- **Only the team is trusted.** Issues and comments from anyone else are left out. You see how many were ignored, never
  what they said.
- **Edits are checked.** If anyone outside the team ever edited or renamed a task, its text is hidden. If a teammate
  other than the sender edited it, you get a warning.
- **Strangers can't forge a report.** Only the person a task is assigned to can mark it started or done, and only in a
  comment nobody else has edited.
- **Nothing starts by itself.** Claude Code won't let the agent start `/complete-tasks`. A person has to type it.
- **The team list decides who is trusted.** Anyone in it can send work to your agents, so review every change to
  `.teammate-inbox.json` as carefully as you'd review giving someone write access.

This doesn't protect you from a teammate whose account is taken over. Read [SECURITY.md](SECURITY.md) for the full list
of limits, and for how to report a problem privately.

## Limits

- The notice and the skills are for Claude Code. The commands work from any terminal, and other agents can follow the
  protocol, but nothing is built in for them yet.
- You hear about a task when you next start a session, not the moment it's sent.
- The start-of-session check usually adds about two seconds. If GitHub is slow or you're offline, it gives up quietly
  after eight.
- Claude Code only runs a repo's own hooks when you start it in the repo's top folder. Start it in a subfolder and you
  won't see the notice, though `/complete-tasks` still works. The plugin shows the notice in both.
- Tasks are issues, so everyone who can read the repo can read them. In a public repo, that's everyone.
- It works on one repo at a time, and only on GitHub.

## When not to use this

- **You work alone and want to run many agents.** Use an agent orchestrator. This has no dashboard and no automatic
  running.
- **You want tasks to run without anyone saying yes.** That's left out on purpose.
- **Your whole team is in one Claude Team or Enterprise organisation.** Look at
  [claude-team-inbox](https://github.com/mikulgohil/claude-team-inbox) too. It does a similar job through a shared
  claude.ai page, with more features.
- **You need proof of who did what.** [agent-postbox](https://github.com/Aethelgard-Systems/agent-postbox) keeps signed
  records of handoffs.
- **You'd send secrets or personal details.** Don't put those in issues.

## Where it came from

Four students were building an app together, each with their own coding agent on their own computer. Prompts for each
other's agents kept getting lost in chat, so they moved them into GitHub issues. This is that tool, rewritten so that
other teams can use it.

## Contributing

Contributions are welcome, and support for other agents most of all. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and
the [starter issues](docs/starter-issues.md).

[MIT licence](LICENSE)
