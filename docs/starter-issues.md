# Starter issues

Real jobs that need doing, small enough for a first pull request. Say on the issue that you're taking one, or open the
issue if there isn't one yet. "Done" always includes `npm run check` passing and a line in `CHANGELOG.md`.

1. **Support Codex CLI.** Add `docs/agents/codex.md` and whatever Codex needs to list, start and report on tasks from
   [the protocol](protocol.md). Check Codex's current docs for how it loads instructions. *Done when* someone can follow the
   page and complete a task sent from Claude Code.
2. **Support Gemini CLI.** The same, in `docs/agents/gemini.md`.
3. **Support Cursor.** The same, in `docs/agents/cursor.md`.
4. **Add a skill for sending.** Today you have to tell your agent about `send`. Add `skills/send-task/SKILL.md`, and add it
   to `SKILLS` in `src/commands/init.mjs`. It must show the person the task and get a yes before sending. *Done when* `init`
   installs it and `test/init.test.mjs` covers it.
5. **Have `doctor` check that teammates can be assigned.** `send` fails if a teammate isn't a collaborator. Look each one up
   with `assignableUsers` in `src/github.mjs`, and report it in `src/commands/doctor.mjs`. *Done when* doctor names anyone who
   can't be assigned and says how to fix it, with a test.
6. **Make the session-start check faster.** `src/commands/hook.mjs` makes three calls, one after another. The label is the
   only thing the third needs from the second, so ask for issues using the label from the local config, and ask again only if
   the trusted config has a different one. *Done when* the usual case makes two calls, a test counts them, and the team still
   comes only from the default branch.
7. **Warn about secrets before sending.** Check outgoing text in `send` and `report` for common key shapes, such as
   `ghp_` and `-----BEGIN PRIVATE KEY`. Stop, and say which line. Never print the secret. *Done when* there are tests for real
   shapes and for ordinary text that must not trigger it.
8. **Share test cases for the protocol.** Add `test/protocol-cases.json`, with comments and edits on one side and the
   expected state on the other, and have `test/trust.test.mjs` run them. *Done when* a tool in another language could use the
   file to check itself.
9. **Try it on GitHub Enterprise Server.** `gh` handles other hosts, but nobody has tested it. *Done when* the README says
   what works, from a real try.
10. **Explain which remote is used.** In a fork with several remotes, `gh` picks one. Have `doctor` name the repo it chose, say
    when there's more than one, and point to `gh repo set-default`. *Done when* there's a test with two remotes.
