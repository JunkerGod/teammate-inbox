---
name: setup
description: Set up this repo for teammate-inbox, or add a teammate to it.
argument-hint: "[teammates' GitHub logins]"
disable-model-invocation: true
---

# setup

Your person wants teammates to be able to send tasks to each other's coding agents in this repo. That needs a team list in
`.teammate-inbox.json` and a label on GitHub.

People they named: $ARGUMENTS

1. Get each teammate's GitHub login and the name to show for them. If your person hasn't given a login, ask. Never guess
   one, because everyone on the list can write prompts for the whole team's agents.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/cli.mjs" init --plugin --dry-run`, with `--member <login>="<Name>"` for each person. Show your
   person what it would change.
3. After their yes, run it again with `--yes` in place of `--dry-run`.
4. Tell them what's left. Nothing works until `.teammate-inbox.json` is merged into the default branch, so offer to open a
   pull request for it. Each teammate also needs Node 22 or later, the GitHub CLI signed in, and this plugin:

   ```
   claude plugin marketplace add JunkerGod/teammate-inbox
   claude plugin install teammate-inbox@teammate-inbox
   ```
