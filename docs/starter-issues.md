# Starter issues

Real jobs that need doing, small enough for a first pull request. Say on the issue that you're taking one, or open the
issue if there isn't one yet. "Done" always includes `npm run check` passing and a line in `CHANGELOG.md`.

1. **Support Codex CLI.** Add `docs/agents/codex.md` and whatever Codex needs to list, start and report on tasks from
   [the protocol](protocol.md). Check Codex's current docs for how it loads instructions. *Done when* someone can follow the
   page and complete a task sent from Claude Code.
2. **Support Gemini CLI.** The same, in `docs/agents/gemini.md`.
3. **Support Cursor.** The same, in `docs/agents/cursor.md`.
4. **Have `doctor` check that teammates can be assigned.** `send` fails if a teammate isn't a collaborator. Look each one up
   with `assignableUsers` in `src/github.mjs`, and report it in `src/commands/doctor.mjs`. *Done when* doctor names anyone who
   can't be assigned and says how to fix it, with a test.
5. **Share test cases for the protocol.** Add `test/protocol-cases.json`, with comments and edits on one side and the
   expected state on the other, and have `test/trust.test.mjs` run them. *Done when* a tool in another language could use the
   file to check itself.
6. **Try it on GitHub Enterprise Server.** `gh` handles other hosts, but nobody has tested it. *Done when* the README says
   what works, from a real try.
7. **Explain which remote is used.** In a fork with several remotes, `gh` picks one. Have `doctor` name the repo it chose, say
    when there's more than one, and point to `gh repo set-default`. *Done when* there's a test with two remotes.
8. **Have `doctor` spot a skill with the same name.** A personal skill called `check-status` in `~/.claude/skills` wins over
   this repo's one, so typing `/check-status` runs the wrong thing. *Done when* doctor names each clash and suggests the
   plugin, whose skills have their own prefix, with a test.
9. **Add an eval.** Pick something the skills promise that `evals/` doesn't check yet, such as carrying on with a reopened
   task. *Done when* the case passes three times in a row, and fails if you take the matching line out of the skill.
