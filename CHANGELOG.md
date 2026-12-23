# Changelog

Changes that people using the tool would notice. Versions follow [semantic versioning](https://semver.org).

## 0.1.0 - unreleased

First version.

- Commands: `init`, `send`, `list`, `started`, `report`, `reply`, `status`, `hook` and `doctor`
- Skills for Claude Code: `send-task`, `complete-tasks` and `check-status`, plus `setup` in the plugin
- Installs into a repo with `init`, or as a Claude Code plugin
- A notice at the start of a session for tasks sent to you, and for new reports on tasks you sent
- Only trusts text written and edited by the team listed on the default branch
- Warns about text that GitHub's page doesn't show, and refuses to send anything shaped like a key
- Says so when it can't check for tasks, including in Claude Code cloud sessions, where it can't run
