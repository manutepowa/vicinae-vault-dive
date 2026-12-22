import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveBwPath } from "../src/lib/bw-path";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vault-dive-test-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function executable(...parts: string[]): Promise<string> {
  const path = join(root, ...parts);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "#!/bin/sh\n");
  await chmod(path, 0o755);
  return path;
}

const resolve = (preference?: string, PATH = "") => resolveBwPath({ preference, env: { PATH }, home: join(root, "home") });
const fnm = ["home", ".local", "share", "fnm", "aliases", "default", "bin", "bw"];

describe("resolveBwPath", () => {
  it("uses the preference over PATH", async () => {
    const preferred = await executable("custom", "bw");
    const onPath = await executable("path", "bw");
    expect(await resolve(preferred, dirname(onPath))).toBe(preferred);
  });

  it("rejects a preference that is not an executable file, without falling back", async () => {
    const onPath = await executable("path", "bw");
    const plain = join(root, "plain");
    await writeFile(plain, "");
    for (const bad of [plain, join(root, "missing"), dirname(onPath), "bw"]) {
      await expect(resolve(bad, dirname(onPath))).rejects.toThrow(`Bitwarden CLI path is not an executable file: ${bad}`);
    }
  });

  it("searches PATH before the install locations, treating a blank preference as empty", async () => {
    await executable(...fnm);
    const onPath = await executable("path", "bw");
    expect(await resolve("  ", `${join(root, "nothing")}:${dirname(onPath)}`)).toBe(onPath);
  });

  it("falls back to ~/.local/bin and then fnm's default alias", async () => {
    const viaFnm = await executable(...fnm);
    expect(await resolve()).toBe(viaFnm);
    const local = await executable("home", ".local", "bin", "bw");
    expect(await resolve()).toBe(local);
  });

  it("reports that bw was not found", async () => {
    await expect(resolve()).rejects.toThrow("Bitwarden CLI (bw) not found. Set its path in the extension preferences.");
  });
});
