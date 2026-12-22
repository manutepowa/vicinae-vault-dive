import { createServer } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BwError, createBwClient } from "../src/lib/bw-client";
import { createBwServer } from "../src/lib/bw-server";
import { createFakeBw, type FakeBw } from "./fake-bw";

let fake: FakeBw;
beforeEach(async () => {
  fake = await createFakeBw();
});
afterEach(async () => {
  await fake.cleanup();
});

async function client(state = "unlocked") {
  const env = fake.env({ FAKE_BW_STATE: state });
  return createBwClient(await createBwServer({ bwPath: fake.bwPath, env }).ensure());
}

const failure = (promise: Promise<unknown>): Promise<BwError> =>
  promise.then(
    () => Promise.reject(new Error("expected a failure")),
    (error: BwError) => error,
  );

describe("session", () => {
  it("gives up on a lock request that is never answered", async () => {
    const path = join(fake.root, "silent.sock");
    const silent = createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(path, resolve));
    try {
      expect(await failure(createBwClient(path, { lockTimeoutMs: 100 }).lock())).toMatchObject({ kind: "unreachable" });
    } finally {
      silent.close();
    }
  });

  it("unlocks, discarding the session key, and locks again", async () => {
    const bw = await client("locked");
    expect((await bw.status()).status).toBe("locked");
    expect(await bw.unlock("correct horse")).toBeUndefined();
    expect((await bw.status()).status).toBe("unlocked");
    await bw.lock();
    expect((await bw.status()).status).toBe("locked");
  });

  it("syncs", async () => {
    const bw = await client();
    await bw.sync();
    expect((await bw.status()).lastSync).toBe("1");
  });
});

describe("errors", () => {
  it("maps a locked vault", async () => {
    const error = await failure((await client("locked")).listLogins());
    expect(error).toBeInstanceOf(BwError);
    expect(error).toMatchObject({ kind: "locked", message: "Vault is locked." });
  });

  it("maps a missing login", async () => {
    const error = await failure((await client("unauthenticated")).unlock("correct horse"));
    expect(error).toMatchObject({ kind: "not-logged-in", message: "You are not logged in." });
  });

  it("passes other bw messages through without the password", async () => {
    const error = await failure((await client("locked")).unlock("wrong-password"));
    expect(error).toMatchObject({ kind: "bw", message: "Invalid master password." });
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain("wrong-password");
  });

  it("never quotes a response it cannot parse", async () => {
    const error = await failure((await client("locked")).unlock("garbage"));
    expect(error).toMatchObject({ kind: "bw", message: "Unexpected response from bw serve (HTTP 200)." });
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain("secret-password");
  });

  it("reports an unreachable server without the password", async () => {
    const error = await failure(createBwClient(fake.socketPath).unlock("correct horse"));
    expect(error).toMatchObject({ kind: "unreachable", message: "Cannot reach bw serve (ENOENT)." });
    expect(`${error.stack} ${JSON.stringify(error)}`).not.toContain("correct horse");
  });
});

describe("items", () => {
  it("lists only live logins, without any secret", async () => {
    const logins = await (await client()).listLogins();
    expect(logins).toStrictEqual([
      { id: "a", name: "Example", username: "alice", uris: ["https://example.com"], folderId: "f1", favorite: true, reprompt: true, hasPassword: true, hasTotp: true, hasNotes: true },
      { id: "e", name: "Empty", username: null, uris: [], folderId: null, favorite: false, reprompt: false, hasPassword: false, hasTotp: false, hasNotes: false },
    ]);
    expect(JSON.stringify(logins)).not.toContain("secret");
  });

  it("gets one item and its TOTP code", async () => {
    const bw = await client();
    expect((await bw.getItem("a")).login?.password).toBe("secret-password");
    expect(await bw.getTotp("a")).toBe("123456");
    expect(await failure(bw.getItem("../../status"))).toMatchObject({ message: "Not found." });
  });

  it("creates, updates and trashes an item", async () => {
    const bw = await client();
    const created = await bw.createItem({ type: 1, name: "New", login: { username: "bob" } });
    expect(created.id).toBe("new");
    await bw.updateItem("new", { ...created, name: "Renamed ñ" });
    expect((await bw.getItem("new")).name).toBe("Renamed ñ");
    await bw.trashItem("new");
    expect((await bw.listLogins()).map((l) => l.id)).toEqual(["a", "e"]);
  });

  it("lists folders", async () => {
    expect(await (await client()).listFolders()).toEqual([
      { id: "f1", name: "Work" },
      { id: null, name: "No Folder" },
    ]);
  });
});
