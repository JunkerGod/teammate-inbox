import path from "node:path";
import { UserError } from "./errors.mjs";
import { run } from "./exec.mjs";

/**
 * @typedef {{ root: () => string, commonDir: () => string, ignored: (files: string[]) => string[] }} Git
 */

/**
 * @param {string} cwd
 * @returns {Git}
 */
export function createGit(cwd) {
  const git = (/** @type {string[]} */ args, /** @type {string} */ input = "") => run("git", args, { cwd, input }).replace(/\r?\n$/, "");
  return {
    root() {
      try {
        return path.resolve(git(["rev-parse", "--show-toplevel"]));
      } catch (error) {
        if (/** @type {any} */ (error).code === "ENOENT") throw new UserError("git isn't installed, or isn't on your PATH.");
        throw new UserError("This folder isn't in a git repo.", "Run this inside a clone of your team's repo.");
      }
    },
    // Shared by every worktree of the clone, so a report counts as seen in all of them.
    commonDir: () => path.resolve(cwd, git(["rev-parse", "--git-common-dir"])),
    ignored(files) {
      try {
        return git(["check-ignore", "--stdin", "--no-index"], files.join("\n")).split("\n").filter(Boolean);
      } catch {
        return []; // exit code 1 means nothing is ignored
      }
    },
  };
}
