import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

export interface ResolveBwOptions {
  preference?: string;
  env?: NodeJS.ProcessEnv;
  home?: string;
}

/** Relative paths are rejected: they would depend on the worker's working directory. */
async function isExecutable(path: string): Promise<boolean> {
  if (!isAbsolute(path)) return false;
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export async function resolveBwPath({ preference, env = process.env, home = homedir() }: ResolveBwOptions = {}): Promise<string> {
  const preferred = preference?.trim();
  if (preferred) {
    if (await isExecutable(preferred)) return preferred;
    throw new Error(`Bitwarden CLI path is not an executable file: ${preferred}`);
  }
  // Vicinae's service PATH does not include the usual user install locations.
  const directories = [
    ...(env.PATH ?? "").split(delimiter),
    join(home, ".local", "bin"),
    join(home, ".local", "share", "fnm", "aliases", "default", "bin"),
  ];
  for (const directory of directories) {
    const candidate = join(directory, "bw");
    if (await isExecutable(candidate)) return candidate;
  }
  throw new Error("Bitwarden CLI (bw) not found. Set its path in the extension preferences.");
}
