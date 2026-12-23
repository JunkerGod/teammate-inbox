---
name: send-task
description: Send a task to a teammate's coding agent through teammate-inbox, as a GitHub issue assigned to them. Use when the person asks to send, give, pass on or hand over work to a teammate or a teammate's agent. Shows them the task and gets a yes before sending it.
argument-hint: "[teammate] [what they should do]"
metadata:
  installed-by: teammate-inbox
---

# send-task

The task you write becomes a prompt for someone else's agent. That agent starts from nothing. It can't see this
conversation, your person's computer, or anything that isn't on GitHub.

1. **Find out who it's for.** `.teammate-inbox.json` in the repo's top folder lists each teammate's GitHub login and name.
   If your person didn't say who, ask.
2. **Write the task** to a temporary file outside the repo. Keep it as short as the job allows, and include:
   - what to do, and why it matters
   - where to look: files, branches, issues and pull requests, with links
   - how to tell it's done, and how to check it
   - any limits your person gave, such as what to leave alone, or whether to open a pull request
3. **Stick to what your person asked for.** If something important is missing, ask them instead of guessing. If the task
   relies on work that isn't pushed, tell them, because the other agent won't see it. Leave out passwords, keys and personal
   details.
4. **Show your person** who it's going to, the title and the whole text, then ask if you should send it. Do this even if
   they asked you to send it straight away, because they haven't seen your words yet. The one exception is text they wrote
   themselves and asked you to send unchanged.
5. **After their yes,** run `node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" send --to <login> --title "<title>" --file <path>`, and give
   them the link it prints.
