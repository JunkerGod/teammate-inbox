# Contributing

Thanks for helping. Bug reports, clearer docs and support for other agents are all useful.

## Set up

You need Node 22 or later and git. You don't need a GitHub sign-in to run the tests.

```bash
git clone https://github.com/JunkerGod/teammate-inbox.git
cd teammate-inbox
npm install
npm run check
```

`npm run check` runs the linter, the type checker and the tests, as CI does.

## Find your way around

- `src/gh.mjs` is the only file that runs `gh`. Tests swap it for `test/helpers/fake.mjs`, an in-memory GitHub.
- `src/tasks.mjs` decides who is trusted and what state a task is in. Read `SECURITY.md` before changing it.
- `src/text.mjs` cleans everything before it's printed.
- `src/commands/` has one file per command, except that `started`, `report` and `reply` share `post.mjs`.
- `docs/protocol.md` describes the format. Code and protocol must agree.
- `skills/` holds what Claude is told to do. `evals/` checks that it does it.

## Changing a skill

Tests can't tell you how Claude reads a skill, so there are also evals. Each one starts a real Claude Code session in a
throwaway repo with a made-up GitHub, then checks what it did.

```bash
npm run evals -- --case refuses-the-risky-parts --runs 1
```

They use your own Claude plan or API credit, and Claude can run shell commands as you while they run. They need bash. Say in
your pull request which cases you ran, or that you couldn't. CI doesn't run them.

## Before you open a pull request

- **Ask first about new features.** Open an issue. This tool stays small: no dashboard, no background process, no worktree
  manager, and nothing that runs a task without a person saying yes.
- **Add a test** that fails without your change. No test may use the network.
- **Don't add packages** that the tool needs to run. It has none.
- **Use made-up people** in tests and examples, such as `alex` and `sam`.
- **Say if you used a coding agent.** That's fine, but read and understand what it wrote before you send it.

New here? Try something in [docs/starter-issues.md](docs/starter-issues.md). If you get stuck, say so on the issue. A half
finished pull request with a question is welcome.

Security problems go through [SECURITY.md](SECURITY.md), not public issues. Everyone here follows the
[code of conduct](CODE_OF_CONDUCT.md).
