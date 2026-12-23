// The only file that runs the GitHub CLI. Tests replace what createGh returns, so none of them touch the network.
import { UserError } from "./errors.mjs";
import { run } from "./exec.mjs";
import { clean } from "./text.mjs";

/**
 * @typedef {{ run: (args: string[], input?: string) => string }} Gh
 */

/**
 * @param {{ cwd: string, timeout?: number }} options
 * @returns {Gh}
 */
export function createGh({ cwd, timeout }) {
  const env = { ...process.env, GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" };
  return {
    run(args, input) {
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
  if (/gh auth login|HTTP 401|Bad credentials|authentication/i.test(text)) {
    return new UserError("The GitHub CLI isn't signed in.", "Run: gh auth login");
  }
  if (/error connecting|dial tcp|no such host|could not resolve host|network is unreachable|timeout/i.test(text)) {
    return new UserError("Couldn't reach GitHub.", "Check your connection and try again.");
  }
  if (/no git remotes|none of the git remotes|not a git repository/i.test(text)) {
    return new UserError("This folder isn't linked to a GitHub repo.", "Run this inside a clone of your team's repo.");
  }
  if (/set-default|No default remote/i.test(text)) {
    return new UserError("gh doesn't know which of this repo's remotes to use.", "Run: gh repo set-default");
  }
  return new UserError(`GitHub said: ${text}`);
}
