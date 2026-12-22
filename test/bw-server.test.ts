import { spawn } from "node:child_process";
import { chmod, mkdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createBwClient } from "../src/lib/bw-client";
import { createBwServer } from "../src/lib/bw-server";
import { alive, createFakeBw, kill, type FakeBw } from "./fake-bw";

let fake: FakeBw;
const strays: number[] = [];
beforeEach(async () => {
  fake = await createFakeBw();
});
afterEach(async () => {
  for (const pid of strays.splice(0)) await kill(pid);
  await fake.cleanup();
});

const server = (extra?: Record<string, string>, startupTimeoutMs?: number) =>
  createBwServer({ bwPath: fake.bwPath, env: fake.env(extra), startupTimeoutMs });

describe("ensure", () => {
  it("starts one detached bw serve on the socket in a 0700 directory", async () => {
    expect(await server().ensure()).toBe(fake.socketPath);
    expect((await stat(join(fake.runtime, "vault-dive"))).mode & 0o777).toBe(0o700);
    const [spawned] = fake.spawns();
    expect(await readFile(fake.pidFile, "utf8")).toBe(String(spawned.pid));
    // Detached: leads its own process group.
    const processStat = await readFile(`/proc/${spawned.pid}/stat`, "utf8");
    expect(processStat.slice(processStat.lastIndexOf(")") + 2).split(" ")[2]).toBe(String(spawned.pid));
  });

  it("passes no password or BW_SESSION to the child, and puts bw's directory first on PATH", async () => {
    const env = fake.env({ BW_SESSION: "SESSION-KEY" });
    const socket = await createBwServer({ bwPath: fake.bwPath, env }).ensure();
    await createBwClient(socket).unlock("correct horse");
    const [spawned] = fake.spawns();
    expect(spawned.argv).toEqual(["serve", "--hostname", `unix://${fake.socketPath}`]);
    expect(spawned.env).not.toHaveProperty("BW_SESSION");
    expect(JSON.stringify(spawned)).not.toContain("correct horse");
    expect(spawned.env.PATH).toBe(`${fake.bin}${delimiter}${env.PATH}`);
    expect(env.BW_SESSION).toBe("SESSION-KEY");
  });

  it("reuses a responding server, across instances and concurrent calls", async () => {
    const first = server();
    await Promise.all([first.ensure(), first.ensure()]);
    await server().ensure();
    expect(fake.spawns()).toHaveLength(1);
  });

  it("starts one server when two workers start at once, and can stop it", async () => {
    await Promise.all([server().ensure(), server().ensure(), server().ensure()]);
    expect(fake.spawns()).toHaveLength(1);
    expect(await server().stop()).toBe(true);
    expect(await alive(fake.spawns()[0].pid)).toBe(false);
  });

  it("replaces a stale socket", async () => {
    await server().ensure();
    await kill(fake.spawns()[0].pid);
    expect((await stat(fake.socketPath)).isSocket()).toBe(true);
    await server().ensure();
    expect(fake.spawns()).toHaveLength(2);
    expect((await createBwClient(fake.socketPath).status()).status).toBe("locked");
  });

  it("replaces a socket that hangs up without answering, as a dying server does", async () => {
    await mkdir(join(fake.runtime, "vault-dive"), { mode: 0o700 });
    const dying = createServer((connection) => connection.destroy());
    await new Promise<void>((resolve) => dying.listen(fake.socketPath, resolve));
    try {
      await server().ensure();
      expect(fake.spawns()).toHaveLength(1);
      expect((await createBwClient(fake.socketPath).status()).status).toBe("locked");
    } finally {
      dying.close();
    }
  });

  it("refuses without XDG_RUNTIME_DIR", async () => {
    const env = fake.env();
    delete env.XDG_RUNTIME_DIR;
    await expect(createBwServer({ bwPath: fake.bwPath, env }).ensure()).rejects.toThrow("XDG_RUNTIME_DIR is not set");
    expect(fake.spawns()).toHaveLength(0);
  });

  it("refuses a runtime directory open to group or others, leaving it as it was", async () => {
    const dir = join(fake.runtime, "vault-dive");
    await mkdir(dir);
    await chmod(dir, 0o750);
    await expect(server().ensure()).rejects.toThrow(`Unsafe runtime directory ${dir}`);
    expect((await stat(dir)).mode & 0o777).toBe(0o750);
    expect(fake.spawns()).toHaveLength(0);
  });

  it("refuses a runtime directory that is a symlink or a file", async () => {
    const dir = join(fake.runtime, "vault-dive");
    await symlink(fake.bin, dir);
    await chmod(fake.bin, 0o700);
    await expect(server().ensure()).rejects.toThrow(`Unsafe runtime directory ${dir}`);
    const env = fake.env({ XDG_RUNTIME_DIR: fake.root });
    await writeFile(join(fake.root, "vault-dive"), "", { mode: 0o600 });
    await expect(createBwServer({ bwPath: fake.bwPath, env }).ensure()).rejects.toThrow("Unsafe runtime directory");
    expect(fake.spawns()).toHaveLength(0);
  });

  it("reports an early exit", async () => {
    await expect(server({ FAKE_BW_MODE: "exit" }).ensure()).rejects.toMatchObject({
      kind: "unreachable",
      message: "bw serve exited during startup (code 1). If you are not logged in, run `bw login` in a terminal.",
    });
  });

  it("reports a bw that cannot be spawned", async () => {
    const missing = createBwServer({ bwPath: join(fake.root, "missing"), env: fake.env() });
    await expect(missing.ensure()).rejects.toThrow("Could not start bw serve");
  });

  it("bounds the startup wait and kills the child that never listened", async () => {
    await expect(server({ FAKE_BW_MODE: "hang" }, 1000).ensure()).rejects.toThrow("bw serve did not start within 1000 ms");
    const [spawned] = fake.spawns();
    await expect.poll(() => alive(spawned.pid)).toBe(false);
  });
});

describe("stop", () => {
  it("ends the server started by another instance", async () => {
    await server().ensure();
    const [spawned] = fake.spawns();
    expect(await server().stop()).toBe(true);
    expect(await alive(spawned.pid)).toBe(false);
    await expect(createBwClient(fake.socketPath).status()).rejects.toMatchObject({ kind: "unreachable" });
  });

  it("does nothing without a pid file", async () => {
    expect(await server().stop()).toBe(false);
  });

  it("does not signal a foreign pid", async () => {
    await mkdir(join(fake.runtime, "vault-dive"), { mode: 0o700 });
    const sleeper = ["-e", "setInterval(() => {}, 1000)", "--"];
    for (const args of [[], ["serve", "--hostname", "unix:///elsewhere/bw.sock"]]) {
      const child = spawn(process.execPath, [...sleeper, ...args], { stdio: "ignore" });
      strays.push(child.pid!);
      await writeFile(fake.pidFile, String(child.pid));
      await expect.poll(() => alive(child.pid!)).toBe(true);
      expect(await server().stop()).toBe(false);
      await new Promise((r) => setTimeout(r, 100));
      expect(child.exitCode ?? child.signalCode).toBeNull();
    }
  });
});
