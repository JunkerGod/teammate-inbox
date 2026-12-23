#!/usr/bin/env node
// Entry point. Checks the Node version before loading anything that needs a newer one.
const major = Number(process.versions.node.split(".")[0]);
const isHook = process.argv[2] === "hook";

if (major < 22) {
  // The hook must never get in the way of starting a session, so it stays quiet.
  if (!isHook) {
    console.error(`teammate-inbox needs Node 22 or later. You have ${process.versions.node}. Get it from https://nodejs.org.`);
    process.exitCode = 1;
  }
} else {
  try {
    const { main } = await import("./src/main.mjs");
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    // For example, a file lost in a half-finished merge.
    if (!isHook) throw error;
  }
}
