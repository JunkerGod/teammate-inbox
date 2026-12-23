import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * Windows looks in the current folder before PATH, so a repo holding its own gh.exe or git.exe would get it run.
 * This finds the real one on PATH instead.
 * @param {string} name
 * @param {{ platform?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function resolveProgram(name, { platform = process.platform, env = process.env } = {}) {
  if (platform !== "win32") return name;
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH");
  for (const dir of (key ? env[key] ?? "" : "").split(";")) {
    const clean = dir.replace(/^"|"$/g, "");
    if (!path.win32.isAbsolute(clean)) continue;
    const file = path.join(clean, `${name}.exe`);
    if (fs.existsSync(file)) return file;
  }
  throw Object.assign(new Error(`${name} not found`), { code: "ENOENT" });
}

/**
 * Runs a program with an argument array. Never uses a shell.
 * @param {string} name
 * @param {string[]} args
 * @param {{ cwd: string, input?: string, timeout?: number, env?: NodeJS.ProcessEnv }} options
 */
export function run(name, args, { cwd, input, timeout = 60_000, env = process.env }) {
  return execFileSync(resolveProgram(name, { env }), args, {
    cwd, input, timeout, env, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024, windowsHide: true,
  });
}
