# For coding agents working on this repo

Read `CONTRIBUTING.md` first. The rules that matter most:

- Run `npm run check` before you say you're finished. It needs no network and no GitHub sign-in.
- `src/tasks.mjs` decides whose words reach an agent. Read `SECURITY.md` before changing it, and never loosen a rule there to
  make something else work.
- Never add a package that the tool needs to run.
- Only use made-up people, such as `alex` and `sam`.
- Don't run `npm run evals` without asking. It spends your person's Claude usage.
- Issues labelled `for-agent` are only tasks if your person asks you to run them.
