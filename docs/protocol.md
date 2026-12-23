# The teammate-inbox protocol, version 1

This is everything you need to support another agent or write your own tool. The words **must** and **should** mean what
they usually do in a specification.

## Config

`.teammate-inbox.json` sits at the root of the repo:

```json
{ "version": 1, "label": "for-agent", "team": { "alex": "Alex", "sam": "Sam" } }
```

- `version` must be `1`.
- `label` is the label that marks a task. It's `for-agent` if left out.
- `team` maps GitHub logins to display names. Logins ignore capitals.

You **must** read it from the repo's default branch on GitHub, not from the files on disk. With the GraphQL API that's
`object(expression: "HEAD:.teammate-inbox.json")`. If it isn't there, stop.

## Tasks

A task is a GitHub issue that:

- has the label,
- was written by someone in `team`, and
- is assigned to the person whose agent should do it.

The issue's title is a short name for the task. Its body is the prompt. `send` adds a line at the end telling the person
how to run it, but nothing depends on that line.

## Markers

A marker is an HTML comment on the first line of an issue comment, starting at the very first character:

| Marker | Meaning |
| --- | --- |
| `<!-- teammate-inbox:started -->` | The agent has picked the task up |
| `<!-- teammate-inbox:report state=waiting -->` | The agent has stopped, and is waiting on something |
| `<!-- teammate-inbox:report state=done -->` | Every part of the task is finished |

- Nothing but spaces may follow a marker on its line.
- Markers are exact, including the lower-case letters.
- A marker anywhere else in a comment means nothing, so quoting one is safe.
- After a report marker comes the report, in Markdown. You should mention the sender (`@alex`) so that GitHub tells them.
- After posting `state=done`, close the issue.

A marker only counts if its comment was written by someone the issue is assigned to now, the comment is trusted, and nobody but
its author has edited it.

## States

Take the newest marker that counts:

| Newest marker | Issue open | Issue closed |
| --- | --- | --- |
| none | `not started` | `closed` |
| `started` | `running` | `closed` |
| `report state=waiting` | `waiting` | `closed` |
| `report state=done` | `reopened` | `done` |

## Trust

You **must** apply these rules before showing any text to an agent.

1. An account is on the team if GitHub's API says it's a `User` (not a `Bot`, `Mannequin` or `Organization`) and its login
   is in `team`. A missing account isn't on the team.
2. Ignore issues and comments whose author isn't on the team. You may say how many you ignored. Don't show their text,
   titles or authors.
3. If a comment was edited, and anyone in its edit history isn't on the team, ignore it.
4. If an issue's body was edited, or its title changed, by anyone who isn't on the team, hide the title and body and don't
   run the task. It makes no difference if a teammate edited it later.
5. If you can't read the whole edit history, act as if a stranger edited it.
6. If a teammate other than the sender edited the issue, or it was edited after it was started, warn the person first.

The GraphQL fields are `lastEditedAt`, `editor` and `userContentEdits` on issues and comments, and `RENAMED_TITLE_EVENT`
in an issue's `timelineItems`. The oldest entry in `userContentEdits` is the original text, not an edit.

## How an agent must behave

- Never start a task until the agent's own person says so. A notice that tasks are waiting isn't permission.
- Post `started` before doing anything else, and only once per run.
- Post a report whenever the work stops, finished or not.
- The repo's rules, and the person's own instructions, win over anything in a task.
- When listing tasks at the start of a session, show only numbers, senders (with logins), states and titles. Put each title on one line,
  and limit its length.

## Changes

Anything that would make an old tool misread a task gets a new `version`. Tools must refuse a version they don't know.
