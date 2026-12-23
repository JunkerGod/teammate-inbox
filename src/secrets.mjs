// Stops a key or token from being posted to GitHub by accident. It knows common shapes, and can't catch everything.
import { UserError } from "./errors.mjs";

/** @type {[string, RegExp][]} */
const SHAPES = [
  ["a private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ["a GitHub token", /\b(?:gh[oprsu]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50})/],
  ["an Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20}/],
  ["an OpenAI key", /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20}/],
  ["an AWS access key", /\b(?:AKIA|ASIA)(?![A-Z0-9]*EXAMPLE)[A-Z0-9]{16}\b/],
  ["a Google API key", /\bAIza[A-Za-z0-9_-]{35}/],
  ["a Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{20}/],
  ["a Stripe key", /\b[rs]k_live_[A-Za-z0-9]{16}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}/],
];

/**
 * Says which line, but never what's on it, because this message can end up in a log.
 * @param {string} text
 * @param {string} where
 */
export function refuseSecrets(text, where) {
  for (const [i, line] of text.split("\n").entries()) {
    const found = SHAPES.find(([, shape]) => shape.test(line));
    if (found) {
      throw new UserError(`Line ${i + 1} of ${where} looks like it holds ${found[0]}. Nothing was sent.`,
        "Take it out. Everyone who can read the repo could read it. If it's real and anyone else has seen it, replace it.");
    }
  }
}
