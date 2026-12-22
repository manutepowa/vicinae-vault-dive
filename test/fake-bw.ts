import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Fake `bw`: only `serve --hostname unix://...`, in-memory data. FAKE_BW_* variables select behaviour. */
const SCRIPT = `#!/usr/bin/env node
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
fs.appendFileSync(path.join(__dirname, "spawns.jsonl"), JSON.stringify({ pid: process.pid, argv: process.argv.slice(2), env: { PATH: process.env.PATH, BW_SESSION: process.env.BW_SESSION } }) + "\\n");
if (process.env.FAKE_BW_MODE === "exit") process.exit(1);
if (process.env.FAKE_BW_MODE === "hang") { setInterval(() => {}, 1000); return; }
const [command, flag, url] = process.argv.slice(2);
if (command !== "serve" || flag !== "--hostname" || !url.startsWith("unix://")) process.exit(2);

let state = process.env.FAKE_BW_STATE || "locked";
let syncs = 0;
const login = (id, name, extra) => ({ object: "item", id, type: 1, name, folderId: null, favorite: false, reprompt: 0, notes: "secret-notes", deletedDate: null,
  fields: [{ name: "pin", value: "secret-field", type: 1 }],
  login: { username: "alice", password: "secret-password", totp: "secret-totp-seed", uris: [{ match: null, uri: "https://example.com" }] }, ...extra });
const items = [
  login("a", "Example", { folderId: "f1", favorite: true, reprompt: 1 }),
  { object: "item", id: "n", type: 2, name: "Note", notes: "secret-note", deletedDate: null },
  login("d", "Deleted", { deletedDate: "2026-01-01T00:00:00.000Z" }),
  { object: "item", id: "e", type: 1, name: "Empty", folderId: null, favorite: false, reprompt: 0, deletedDate: null, login: {} },
];
const folders = [{ object: "folder", id: "f1", name: "Work" }, { object: "folder", id: null, name: "No Folder" }];

http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const send = (code, payload) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(payload)); };
    const ok = (data) => send(200, { success: true, data });
    const fail = (message) => send(400, { success: false, message });
    if (req.headers.host !== "localhost:8087") { res.writeHead(403); return res.end(); }
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
    const route = req.method + " " + req.url;
    if (route === "GET /status") return ok({ object: "template", template: { status: state, userEmail: "alice@example.com", lastSync: String(syncs) } });
    if (state === "unauthenticated") return fail("You are not logged in.");
    if (route === "POST /unlock") {
      if (body.password === "garbage") { res.writeHead(200); return res.end("secret-password not json"); }
      if (body.password !== "correct horse") return fail("Invalid master password.");
      state = "unlocked";
      return ok({ object: "message", title: "Your vault is now unlocked!", raw: "SESSION-KEY", message: "export BW_SESSION=SESSION-KEY" });
    }
    if (route === "POST /lock") { state = "locked"; return ok({ object: "message", title: "Your vault is locked." }); }
    if (route === "POST /sync") { syncs++; return ok({ object: "message", title: "Syncing complete." }); }
    if (state !== "unlocked") return fail("Vault is locked.");
    if (route === "GET /list/object/items") return ok({ object: "list", data: items });
    if (route === "GET /list/object/folders") return ok({ object: "list", data: folders });
    if (route === "POST /object/item") { const item = { ...body, object: "item", id: "new", deletedDate: null }; items.push(item); return ok(item); }
    const match = /^\\/object\\/(item|totp)\\/([^/]+)$/.exec(req.url);
    const index = match ? items.findIndex((i) => i.id === decodeURIComponent(match[2])) : -1;
    if (index < 0) return fail("Not found.");
    if (req.method === "GET" && match[1] === "totp") return ok({ object: "string", data: "123456" });
    if (req.method === "GET") return ok(items[index]);
    if (req.method === "PUT") { items[index] = { ...body, object: "item", id: items[index].id }; return ok(items[index]); }
    if (req.method === "DELETE") { items[index].deletedDate = "2026-02-02T00:00:00.000Z"; return send(200, { success: true }); }
    fail("Not found.");
  });
}).listen(url.slice("unix://".length));
`;

export interface Spawn {
  pid: number;
  argv: string[];
  env: Record<string, string>;
}

export interface FakeBw {
  root: string;
  bin: string;
  bwPath: string;
  runtime: string;
  socketPath: string;
  pidFile: string;
  /** Environment for the server; PATH holds only `node` and the launch tools, so no real `bw` is reachable by name. */
  env: (extra?: Record<string, string>) => Record<string, string>;
  spawns: () => Spawn[];
  cleanup: () => Promise<void>;
}

export async function createFakeBw(): Promise<FakeBw> {
  const root = await mkdtemp(join(tmpdir(), "vault-dive-test-"));
  const bin = join(root, "bin");
  const nodeBin = join(root, "node-bin");
  const runtime = join(root, "run");
  for (const dir of [bin, nodeBin, runtime]) await mkdir(dir, { mode: 0o700 });
  await symlink(process.execPath, join(nodeBin, "node"));
  for (const tool of ["flock", "sh", "rm"]) await symlink(join("/usr/bin", tool), join(nodeBin, tool));
  const bwPath = join(bin, "bw");
  await writeFile(bwPath, SCRIPT);
  await chmod(bwPath, 0o755);
  const spawns = (): Spawn[] => {
    try {
      return readFileSync(join(bin, "spawns.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Spawn);
    } catch {
      return [];
    }
  };
  return {
    root,
    bin,
    bwPath,
    runtime,
    socketPath: join(runtime, "vault-dive", "bw.sock"),
    pidFile: join(runtime, "vault-dive", "bw.pid"),
    env: (extra = {}) => ({ PATH: nodeBin, XDG_RUNTIME_DIR: runtime, ...extra }),
    spawns,
    cleanup: async () => {
      for (const { pid } of spawns()) await kill(pid);
      await rm(root, { recursive: true, force: true });
    },
  };
}

export async function alive(pid: number): Promise<boolean> {
  // A zombie has an empty cmdline.
  return (await readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => "")) !== "";
}

export async function kill(pid: number): Promise<void> {
  if (!(await alive(pid))) return;
  process.kill(pid, "SIGKILL");
  while (await alive(pid)) await new Promise((r) => setTimeout(r, 10));
}
