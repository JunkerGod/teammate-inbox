import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { doctor } from "./commands/doctor.mjs";
import { hook } from "./commands/hook.mjs";
import { init } from "./commands/init.mjs";
import { list } from "./commands/list.mjs";
import { reply, report, started } from "./commands/post.mjs";
import { send } from "./commands/send.mjs";
import { status } from "./commands/status.mjs";
import { UserError } from "./errors.mjs";
import { createGh } from "./gh.mjs";
import { createGit } from "./git.mjs";
import { oneLine } from "./text.mjs";
import { VERSION } from "./version.mjs";

/**
 * @typedef {{ cwd: string, gh: import("./gh.mjs").Gh, git: import("./git.mjs").Git, print: (text: string) => void, printError: (text: string) => void,
 *   now: () => Date, ask: ((question: string) => Promise<string>) | null, packageRoot: string, nodeVersion: string }} Context
 * @typedef {{ values: Record<string, string | boolean | string[] | undefined>, positionals: string[] }} Args
 * @typedef {(context: Context, args: Args) => void | number | Promise<void | number>} Command
 */

const text = { type: /** @type {const} */ ("string") };
const flag = { type: /** @type {const} */ ("boolean") };

/** @type {Record<string, { run: Command, options: import("node:util").ParseArgsConfig["options"], positionals: number }>} */
const COMMANDS = {
  init: { run: init, options: { member: { ...text, multiple: true }, yes: { ...flag, short: "y" }, plugin: flag, "dry-run": flag }, positionals: 0 },
  send: { run: send, options: { to: text, title: text, file: text, "dry-run": flag }, positionals: 0 },
  list: { run: list, options: { json: flag }, positionals: 0 },
  started: { run: started, options: { "dry-run": flag }, positionals: 1 },
  report: { run: report, options: { state: text, file: text, "dry-run": flag }, positionals: 1 },
  reply: { run: reply, options: { file: text, "dry-run": flag }, positionals: 1 },
  status: { run: status, options: { all: flag, json: flag }, positionals: 0 },
  hook: { run: hook, options: { plugin: flag }, positionals: 0 },
  doctor: { run: doctor, options: {}, positionals: 0 },
};

const HELP = `teammate-inbox ${VERSION}
Hand tasks between teammates' coding agents using only GitHub issues.

  init [--member <login>=<Name>]... [--plugin] [--yes] [--dry-run]
                                                           Set up this repo, or update it. --plugin adds only the
                                                           team list, for teams that install the plugin
  send --to <login> --title "..." --file <prompt.md> [--dry-run]
                                                           Send a task to a teammate
  list [--json]                                            Show your open tasks
  started <number> [--dry-run]                             Tell the sender you've started
  report <number> --state done|waiting --file <report.md> [--dry-run]
                                                           Send a report. "done" closes the task
  reply <number> --file <reply.md> [--dry-run]             Answer a question on a task, or add to it
  status [--all] [--json]                                  Show every task, and what's new
  doctor                                                   Check your setup
  hook                                                     Used by Claude Code when a session starts
`;

/** @param {string} question */
async function askInTerminal(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // Ctrl-C and Ctrl-D close the terminal without an answer.
    const closed = new Promise((_, reject) => terminal.once("close", () => reject(new UserError("\nStopped. Nothing was changed."))));
    return (await Promise.race([terminal.question(question), closed])).trim();
  } finally {
    terminal.close();
  }
}

/**
 * @param {string[]} argv
 * @param {Partial<Context>} [overrides] Replaced in tests.
 * @returns {Promise<number>} The exit code.
 */
export async function main(argv, overrides = {}) {
  const [name, ...rest] = argv;
  const isHook = name === "hook";
  const cwd = overrides.cwd ?? ((isHook && process.env.CLAUDE_PROJECT_DIR) || process.cwd());
  /** @type {Context} */
  const context = {
    cwd,
    gh: createGh({ cwd, budget: isHook ? 8000 : undefined }),
    git: createGit(cwd),
    print: (line) => console.log(line),
    printError: (line) => console.error(line),
    now: () => new Date(),
    ask: process.stdin.isTTY && process.stdout.isTTY ? askInTerminal : null,
    packageRoot: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."),
    nodeVersion: process.versions.node,
    ...overrides,
  };

  if (!name || ["help", "--help", "-h"].includes(name) || rest.includes("--help") || rest.includes("-h")) {
    context.print(HELP);
    return 0;
  }
  if (["--version", "-v"].includes(name)) {
    context.print(VERSION);
    return 0;
  }
  try {
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
    if (!command) throw new UserError(`There's no "${oneLine(name)}" command.`, "Run: teammate-inbox --help");
    let args;
    try {
      args = parseArgs({ args: rest, options: command.options, allowPositionals: true, strict: true });
    } catch (error) {
      throw new UserError(oneLine(/** @type {Error} */ (error).message, 200), "Run: teammate-inbox --help");
    }
    if (args.positionals.length > command.positionals) throw new UserError(`Didn't expect "${oneLine(args.positionals[command.positionals])}".`, "Put quotes around text with spaces. Run: teammate-inbox --help");
    return (await command.run(context, /** @type {Args} */ (args))) || 0;
  } catch (error) {
    if (isHook) return 0;
    if (!(error instanceof UserError)) throw error;
    context.printError(error.message);
    if (error.fix) context.printError(`Fix: ${error.fix}`);
    return 1;
  }
}
