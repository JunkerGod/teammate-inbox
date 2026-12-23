// The only file that runs the GitHub CLI. Tests replace what createGh returns, so none of them touch the network.
import { UserError } from "./errors.mjs";
import { run } from "./exec.mjs";
import { clean } from "./text.mjs";

/**
 * @typedef {{ run: (args: string[], input?: string) => string }} Gh
 */

/**
 * @param {{ cwd: string, budget?: number }} options budget is how many milliseconds all the calls may take together.
 * @returns {Gh}
 */
export function createGh({ cwd, budget }) {
  const deadline = budget ? Date.now() + budget : null;
  const env = { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" };
  return {
    run(args, input) {
      const timeout = deadline === null ? undefined : Math.max(1, deadline - Date.now());
      try {
        return run("gh", args, { cwd, input, timeout, env });
      } catch (error) {
        throw explain(/** @type {any} */ (error));
      }
    },
  };
}

/**
 * Turns a failed gh call into something the person can act on.
 * @param {{ code?: string, stderr?: string, message: string }} error
 */
export function explain(error) {
  if (error.code === "ENOENT") {
    return new UserError("The GitHub CLI (gh) isn't installed, or isn't on your PATH.", "Install it from https://cli.github.com, then run: gh auth login");
  }
  if (error.code === "ETIMEDOUT") return new UserError("GitHub took too long to answer.", "Check your connection and try again.");
  const text = clean(String(error.stderr || error.message)).trim();
  // Cloud sessions send gh through a proxy that turns away every GraphQL request. The other API doesn't say who edited a
  // task, so falling back to it would mean trusting text that an outsider may have changed.
  if (/GraphQL is not available from Claude Code/i.test(text)) {
    return new UserError("This tool can't run in a Claude Code cloud session, because GitHub's GraphQL API is blocked there.", "Open the repo in Claude Code on your own computer.");
  }
  if (/gh auth login|HTTP 401|Bad credentials|authentication/i.test(text)) {
    return new UserError("The GitHub CLI isn't signed in.", "Run: gh auth login");
  }
  if (/error connecting|dial tcp|no such host|could not resolve host|network is unreachable|timeout/i.test(text)) {
    return new UserError("Couldn't reach GitHub.", "Check your connection and try again.");
  }
  if (/no git remotes|none of the git remotes|not a git repository/i.test(text)) {
    return new UserError("This folder isn't linked to a GitHub repo.", "Run this inside a clone of your team's repo.");
  }
  if (/Could not resolve to a Repository/i.test(text)) {
    return new UserError("GitHub can't find this repo, or your account can't see it.", "Check which account you're using with: gh auth status");
  }
  if (/set-default|No default remote/i.test(text)) {
    return new UserError("gh doesn't know which of this repo's remotes to use.", "Run: gh repo set-default");
  }
  return new UserError(`GitHub said: ${text}`);
}
