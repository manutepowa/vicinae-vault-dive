import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBwClient, type BwClient } from "../src/lib/bw-client";
import { createBwServer } from "../src/lib/bw-server";
import { formValues } from "../src/lib/login-form";
import { createSession } from "../src/lib/session";
import type { Services } from "../src/services";
import { createFakeBw, type FakeBw } from "./fake-bw";

let fake: FakeBw;
beforeEach(async () => {
  fake = await createFakeBw();
});
afterEach(async () => {
  await fake.cleanup();
});

describe("create, edit and trash through the real client and server", () => {
  it("writes each change to bw and reloads the list", async () => {
    const server = createBwServer({ bwPath: fake.bwPath, env: fake.env() });
    let client!: BwClient;
    const services = {
      connect: async () => (client = createBwClient(await server.ensure())),
      stopServer: () => server.stop(),
      confirm: vi.fn(async () => true),
      toast: vi.fn(async () => () => {}),
    } as unknown as Services;
    const session = createSession(services);
    await session.start();
    await session.unlock("correct horse");

    const blank = { name: "", username: "", password: "", totp: "", websites: "", folderId: "", notes: "" };
    expect(await session.save(null, blank, { ...blank, name: "Created", password: " pw " })).toBe(true);
    expect(session.snapshot().logins.map((l) => l.name)).toContain("Created");
    expect((await client.getItem("new")).login?.password).toBe(" pw ");

    const before = await client.getItem("a");
    const opened = formValues(before);
    expect(await session.save("a", opened, { ...opened, username: "bob" })).toBe(true);
    expect(await client.getItem("a")).toStrictEqual({ ...before, login: { ...before.login, username: "bob" } });

    const login = session.snapshot().logins.find((l) => l.id === "a")!;
    expect(await session.trash(login)).toBe(true);
    expect((await client.getItem("a")).deletedDate).toBeTruthy();
    expect(session.snapshot().logins.map((l) => l.id)).not.toContain("a");
    await server.stop();
  });
});
