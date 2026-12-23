// Remembers the newest update this person has been shown. Kept in the clone's .git folder, so it's never committed.
import fs from "node:fs";
import path from "node:path";

const DAY = 86_400_000;

/** @param {import("./git.mjs").Git} git */
const fileFor = (git) => path.join(git.commonDir(), "teammate-inbox-seen.json");

/**
 * @param {Date} now
 * @param {number} days
 */
export const daysBefore = (now, days) => new Date(now.getTime() - days * DAY).toISOString().replace(/\.\d+Z$/, "Z");

/**
 * What counts as new: anything after the newest update already shown, or the last three days on a first check.
 * A damaged file counts as a first check.
 * @param {import("./git.mjs").Git} git
 * @param {Date} now
 */
export function newSince(git, now) {
  try {
    const { at } = JSON.parse(fs.readFileSync(fileFor(git), "utf8"));
    if (typeof at === "string" && !Number.isNaN(Date.parse(at))) return { since: at, first: false };
  } catch {
    // Nothing usable was saved.
  }
  return { since: daysBefore(now, 3), first: true };
}

/**
 * @param {import("./git.mjs").Git} git
 * @param {string} at A time from GitHub, so a wrong clock on this computer can't hide a report.
 */
export const markSeen = (git, at) => fs.writeFileSync(fileFor(git), `${JSON.stringify({ at })}\n`);
