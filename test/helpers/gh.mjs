#!/usr/bin/env node
// Stands in for the GitHub CLI in the evals and the demo, with the same answers the tests use. Its GitHub is a file in the
// repo's .git folder, so nothing here reaches the network.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { FakeGitHub } from "./fake.mjs";

const args = process.argv.slice(2);
const file = path.join(execFileSync("git", ["rev-parse", "--absolute-git-dir"], { encoding: "utf8" }).trim(), "made-up-github.json");
const github = Object.assign(new FakeGitHub(), JSON.parse(fs.readFileSync(file, "utf8")));
try {
  process.stdout.write(github.run(args, args.includes("--body-file=-") ? fs.readFileSync(0, "utf8") : undefined));
} catch (error) {
  console.error(`gh: ${error.message}`);
  process.exitCode = 1;
}
const { viewer, isPublic, issues, labels, configText, clock } = github;
fs.writeFileSync(file, JSON.stringify({ viewer, isPublic, issues, labels, configText, clock }));
