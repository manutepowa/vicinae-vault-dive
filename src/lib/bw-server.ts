import { spawn } from "node:child_process";
import { lstat, mkdir, readFile, rm } from "node:fs/promises";
import { request } from "node:http";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { BwError, SERVE_HOST } from "./bw-client";

export interface BwServerOptions {
  bwPath: string;
  env?: NodeJS.ProcessEnv;
  startupTimeoutMs?: number;
}

const POLL_MS = 50;
const PROBE_TIMEOUT_MS = 5000;
/** Exit code of flock when another server holds the lock. */
const LOCK_HELD = 75;
/**
 * Runs under a lock that bw inherits and holds for as long as it lives, so workers starting at once
 * cannot remove each other's socket or run two servers, and a killed worker leaves no stale lock.
 */
const LAUNCH = 'rm -f -- "$1"; printf %s "$$" > "$2"; exec "$0" serve --hostname "unix://$1"';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const unreachable = (message: string) => new BwError("unreachable", message);

/** The socket is world-connectable (mode 775), so this directory is what protects it. */
async function runtimeDirectory(env: NodeJS.ProcessEnv): Promise<string> {
  const base = env.XDG_RUNTIME_DIR;
  if (!base || !isAbsolute(base)) throw unreachable("XDG_RUNTIME_DIR is not set; refusing to start bw serve.");
  const directory = join(base, "vault-dive");
  await mkdir(directory, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.uid !== process.getuid!() || (info.mode & 0o077) !== 0) {
    throw unreachable(`Unsafe runtime directory ${directory}: it must be your own directory with mode 0700.`);
  }
  return directory;
}

/** A dying server still accepts for a moment, then hangs up (ECONNRESET, EPIPE): nothing answered. */
function answers(socketPath: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const probe = request({ socketPath, path: "/status", headers: { Host: SERVE_HOST }, timeout: timeoutMs }, (response) => {
      response.resume();
      resolve(true);
    });
    probe.on("timeout", () => probe.destroy(new Error("timeout")));
    probe.on("error", (error: NodeJS.ErrnoException) => {
      if (["ENOENT", "ECONNREFUSED", "ENOTSOCK", "ECONNRESET", "EPIPE"].includes(error.code ?? "")) resolve(false);
      else reject(unreachable(`bw serve is not responding (${error.code ?? error.message}).`));
    });
    probe.end();
  });
}

/** Guards against a recycled pid: only our own `bw serve` on our socket may be signalled. */
async function isOurServer(pid: number, socketPath: string): Promise<boolean> {
  const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "");
  return cmdline.endsWith(`\0serve\0--hostname\0unix://${socketPath}\0`);
}

export function createBwServer({ bwPath, env = process.env, startupTimeoutMs = 15_000 }: BwServerOptions) {
  let pending: Promise<string> | undefined;

  async function start(): Promise<string> {
    const directory = await runtimeDirectory(env);
    const socketPath = join(directory, "bw.sock");
    if (await answers(socketPath, PROBE_TIMEOUT_MS)) return socketPath;

    // The npm build is a `#!/usr/bin/env node` script and node lives next to it.
    const childEnv: NodeJS.ProcessEnv = { ...env, PATH: [dirname(bwPath), env.PATH].filter(Boolean).join(delimiter) };
    delete childEnv.BW_SESSION;
    const lock = ["--no-fork", "--nonblock", "--conflict-exit-code", String(LOCK_HELD), join(directory, "bw.lock")];
    let failure: BwError | undefined;
    let lockHeld = false;
    const launch = () => {
      const child = spawn("flock", [...lock, "sh", "-c", LAUNCH, bwPath, socketPath, join(directory, "bw.pid")], {
        detached: true,
        stdio: "ignore",
        env: childEnv,
      });
      child.once("error", (error) => {
        failure = unreachable(`Could not start bw serve: ${error.message}`);
      });
      child.once("exit", (code, signal) => {
        if (code === LOCK_HELD) lockHeld = true;
        else if (code === 126 || code === 127) failure = unreachable(`Could not start bw serve: ${bwPath} cannot be run.`);
        else {
          failure = unreachable(
            `bw serve exited during startup (${signal ?? `code ${code}`}). If you are not logged in, run \`bw login\` in a terminal.`,
          );
        }
      });
      child.unref();
      return child;
    };

    let child = launch();
    const deadline = Date.now() + startupTimeoutMs;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      if (await answers(socketPath, Math.max(1, deadline - Date.now())).catch(() => false)) return socketPath;
      if (lockHeld) {
        // Another worker's server is starting, or one is stopping: try again until either answers.
        lockHeld = false;
        child = launch();
      }
      await sleep(POLL_MS);
    }
    child.kill();
    throw unreachable(`bw serve did not start within ${startupTimeoutMs} ms.`);
  }

  return {
    /** Resolves to the socket of a running server, starting one if needed. */
    ensure(): Promise<string> {
      pending ??= start().finally(() => {
        pending = undefined;
      });
      return pending;
    },

    /** Ends the server; false if the pid file does not point to one. */
    async stop(): Promise<boolean> {
      const directory = await runtimeDirectory(env);
      const socketPath = join(directory, "bw.sock");
      const pidFile = join(directory, "bw.pid");
      const pid = Number(await readFile(pidFile, "utf8").catch(() => ""));
      if (!Number.isInteger(pid) || pid <= 1 || !(await isOurServer(pid, socketPath))) return false;
      process.kill(pid, "SIGTERM");
      const deadline = Date.now() + startupTimeoutMs;
      while (await isOurServer(pid, socketPath)) {
        if (Date.now() >= deadline) throw unreachable("bw serve did not stop.");
        await sleep(POLL_MS);
      }
      await rm(pidFile, { force: true });
      return true;
    },
  };
}
