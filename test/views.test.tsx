import React from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vicinae/api", () => import("./vicinae-mock"));

import { BwError, type BwClient, type BwItem, type LoginSummary } from "../src/lib/bw-client";
import type { Services, ToastKind } from "../src/services";
import { VaultView } from "../src/views/vault-view";
import * as api from "./vicinae-mock";
import { navigation, NavigationProvider } from "./vicinae-mock";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const summary = (id: string, name: string, extra: Partial<LoginSummary> = {}): LoginSummary => ({
  id,
  name,
  username: "alice",
  uris: ["https://www.example.com/login", "androidapp://com.example.app", "other.example.org"],
  folderId: "f1",
  favorite: false,
  reprompt: false,
  hasPassword: true,
  hasTotp: true,
  hasNotes: true,
  ...extra,
});
const logins = [
  summary("a", "Example"),
  summary("r", "Bank", { reprompt: true }),
  summary("e", "Empty", { username: null, uris: [], folderId: null, hasPassword: false, hasTotp: false, hasNotes: false }),
  summary("m", "Mobile only", { uris: ["androidapp://com.example.app"] }),
];
const item: BwItem = { id: "a", type: 1, name: "Example", notes: "secret-notes", login: { password: "secret-password" } };

type Fn = ReturnType<typeof vi.fn>;
let client: Record<keyof BwClient, Fn>;
let services: Record<keyof Services, Fn>;
let toasts: [ToastKind, string, string?][];
let status: "locked" | "unlocked" | "unauthenticated";
let renderer: ReactTestRenderer;

beforeEach(() => {
  status = "unlocked";
  toasts = [];
  client = {
    status: vi.fn(async () => ({ status })),
    unlock: vi.fn(async (password: string) => {
      if (password !== "correct horse") throw new BwError("bw", "Invalid master password.");
      status = "unlocked";
    }),
    lock: vi.fn(async () => {}),
    sync: vi.fn(async () => {}),
    listLogins: vi.fn(async () => logins),
    listFolders: vi.fn(async () => [
      { id: "f1", name: "Work" },
      { id: null, name: "No Folder" },
    ]),
    getItem: vi.fn(async () => item),
    getTotp: vi.fn(async () => "987654"),
    createItem: vi.fn(),
    updateItem: vi.fn(),
    trashItem: vi.fn(),
  };
  services = {
    connect: vi.fn(async () => client as unknown as BwClient),
    stopServer: vi.fn(async () => true),
    copy: vi.fn(async () => {}),
    openUrl: vi.fn(async () => {}),
    showHud: vi.fn(async () => {}),
    openPreferences: vi.fn(async () => {}),
    toast: vi.fn(async (kind: ToastKind, title: string, message?: string) => {
      toasts.push([kind, title, message]);
      return (k: ToastKind, t: string, m?: string) => void toasts.push([k, t, m]);
    }),
  };
});

afterEach(async () => {
  await act(async () => renderer?.unmount());
  // Rule 1: the views only reach side effects through the injected services.
  for (const direct of [api.Clipboard.copy, api.open, api.closeMainWindow, api.showHUD, api.showToast, api.openExtensionPreferences]) {
    expect(direct).not.toHaveBeenCalled();
  }
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

async function mount() {
  await act(async () => {
    renderer = create(<NavigationProvider root={<VaultView services={services as unknown as Services} />} />);
  });
  await flush();
}

const top = (): ReactTestInstance => {
  const views = renderer.root.findAll((n) => n.type === ("view" as never));
  return views[views.length - 1];
};
const nodes = (type: string, scope: ReactTestInstance = top()) => scope.findAll((n) => n.type === (type as never));
const rows = () => nodes("item").map((n) => n.props.title as string);
const row = (title: string, subtitle?: string) => {
  const found = nodes("item").find((n) => n.props.title === title && (subtitle === undefined || n.props.subtitle === subtitle));
  if (!found) throw new Error(`No row ${title} ${subtitle ?? ""} in ${rows().join(", ")}`);
  return found;
};
const actionTitles = (scope: ReactTestInstance) => nodes("action", scope).map((n) => n.props.title as string);
const action = (title: string, scope: ReactTestInstance = top()) => {
  const found = nodes("action", scope).find((n) => n.props.title === title);
  if (!found) throw new Error(`No action ${title} in ${actionTitles(scope).join(", ")}`);
  return found;
};
async function run(title: string, scope?: ReactTestInstance) {
  const found = action(title, scope);
  // Like Vicinae, do not wait for the action's own promise.
  await act(async () => void found.props.onAction());
  await flush();
}
const field = () => nodes("password-field")[0];
async function submit(password: string) {
  await act(async () => field().props.onChange(password));
  const button = nodes("action").find((n) => n.props.onSubmit)!;
  await act(async () => button.props.onSubmit({ password }));
  await flush();
}
const emptyTitle = () => nodes("empty")[0]?.props.title as string | undefined;
const details = async (name: string) => run("Show Details", row(name));
/** Everything rendered, props included, for "no secret anywhere" checks. */
const rendered = () => JSON.stringify(renderer.toJSON());

describe("startup (rule 2)", () => {
  it("goes straight to the list when already unlocked", async () => {
    await mount();
    expect(rows()).toEqual(["Example", "Bank", "Empty", "Mobile only"]);
    expect(navigation.depth()).toBe(1);
  });

  it("shows the unlock form when locked", async () => {
    status = "locked";
    await mount();
    expect(field()).toBeDefined();
    expect(client.listLogins).not.toHaveBeenCalled();
  });

  it("shows a setup screen for a startup error, with retry, preferences and the login command", async () => {
    services.connect.mockRejectedValueOnce(new Error("Bitwarden CLI (bw) not found."));
    await mount();
    expect(nodes("empty")[0].props.description).toBe("Bitwarden CLI (bw) not found.");
    await run("Open Extension Preferences");
    expect(services.openPreferences).toHaveBeenCalled();
    await run("Copy `bw login` Command");
    expect(services.copy.mock.calls).toEqual([["bw login"]]);
    await run("Retry");
    expect(rows()).toContain("Example");
  });

  it("explains bw login when not logged in", async () => {
    status = "unauthenticated";
    await mount();
    expect(nodes("empty")[0].props.description).toBe("You are not logged in. Run `bw login` in a terminal, then retry.");
    expect(client.listLogins).not.toHaveBeenCalled();
  });
});

describe("unlock form (rule 3)", () => {
  beforeEach(async () => {
    status = "locked";
    await mount();
  });

  it("shows bw's message on a wrong password, clears it and accepts the next one", async () => {
    await submit("wrong");
    expect(field().props.error).toBe("Invalid master password.");
    expect(field().props.value).toBe("");
    expect(field().props.storeValue).toBeFalsy();
    await submit("correct horse");
    expect(rows()).toContain("Example");
    expect(rendered()).not.toContain("correct horse");
  });

  it("ignores a second submit while one is running", async () => {
    const pending = deferred();
    client.unlock.mockReturnValue(pending.promise);
    await submit("correct horse");
    await submit("correct horse");
    expect(client.unlock).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve());
  });
});

describe("list (rule 4)", () => {
  it("filters natively on name, username and site hostnames, showing the folder", async () => {
    await mount();
    expect(nodes("list")[0].props.filtering).toBe(true);
    expect(row("Example").props).toMatchObject({
      subtitle: "alice",
      keywords: ["alice", "www.example.com", "com.example.app", "other.example.org"],
      accessories: [{ text: "Work" }],
    });
    expect(row("Empty").props).toMatchObject({ keywords: [], accessories: [] });
  });
});

describe("details (rule 5)", () => {
  it("opens with Enter and lists the available fields without fetching secrets", async () => {
    await mount();
    expect(actionTitles(row("Example"))[0]).toBe("Show Details");
    await details("Example");
    expect(nodes("item").map((n) => [n.props.title, n.props.subtitle])).toEqual([
      ["Username", "alice"],
      ["Password", "••••••••"],
      ["One-Time Code", "••••••"],
      ["Website", "https://www.example.com/login"],
      ["Website", "androidapp://com.example.app"],
      ["Website", "other.example.org"],
      ["Notes", "Hidden"],
    ]);
    expect(client.getItem).not.toHaveBeenCalled();
    expect(client.getTotp).not.toHaveBeenCalled();
  });

  it("copies a field with Enter, and opens a site with Copy URL second", async () => {
    await mount();
    await details("Example");
    expect(actionTitles(row("Username"))[0]).toBe("Copy Username");
    expect(actionTitles(row("Password"))[0]).toBe("Copy Password");
    expect(actionTitles(row("One-Time Code"))[0]).toBe("Copy One-Time Code");
    expect(actionTitles(row("Notes"))[0]).toBe("Copy Notes");
    const site = row("Website", "other.example.org");
    expect(actionTitles(site).slice(0, 2)).toEqual(["Open Website", "Copy URL"]);
    await act(async () => nodes("action", site)[0].props.onAction());
    expect(services.openUrl).toHaveBeenCalledWith("https://other.example.org/");
    await run("Copy URL", site);
    expect(services.copy.mock.calls).toEqual([["other.example.org"]]);
  });

  it("omits fields that do not exist", async () => {
    await mount();
    await details("Empty");
    expect(rows()).toEqual([]);
  });
});

describe("account actions (rule 6)", () => {
  const account = [
    ["Copy Password", { modifiers: ["alt"], key: "p" }],
    ["Copy Username", { modifiers: ["alt"], key: "u" }],
    ["Copy One-Time Code", { modifiers: ["alt"], key: "t" }],
    ["Open Website", "open"],
    ["Sync Vault", "refresh"],
    ["Lock Vault", { modifiers: ["alt"], key: "l" }],
  ];
  const shortcuts = (scope: ReactTestInstance) =>
    nodes("action", scope)
      .filter((n) => n.props.shortcut)
      .map((n) => [n.props.title, n.props.shortcut]);

  it("has the same actions and shortcuts in the list and in every details row", async () => {
    await mount();
    expect(shortcuts(row("Example"))).toEqual(account);
    await details("Example");
    for (const detail of nodes("item")) expect(shortcuts(detail)).toEqual(account);
  });

  it("omits actions for missing fields", async () => {
    await mount();
    expect(actionTitles(row("Empty"))).toEqual(["Show Details", "Sync Vault", "Lock Vault"]);
  });

  it("never binds alt+a", async () => {
    await mount();
    const check = () => {
      for (const node of nodes("action", renderer.root)) {
        const shortcut = node.props.shortcut;
        expect(shortcut?.key === "a" && shortcut.modifiers.includes("alt")).toBeFalsy();
      }
    };
    check();
    await details("Example");
    check();
  });
});

describe("copying (rule 7)", () => {
  it.each([
    ["Password", "Copy Password", "secret-password", "Password copied"],
    ["One-Time Code", "Copy One-Time Code", "987654", "One-time code copied"],
    ["Notes", "Copy Notes", "secret-notes", "Notes copied"],
  ])("fetches the %s on demand, copies it concealed and shows a HUD", async (title, name, secret, hud) => {
    await mount();
    await details("Example");
    await run(name, row(title));
    expect(services.copy.mock.calls).toEqual([[secret, { concealed: true }]]);
    expect(services.showHud).toHaveBeenCalledWith(hud);
    expect(rendered()).not.toContain(secret);
    expect(JSON.stringify(toasts)).not.toContain(secret);
  });

  it("copies the username normally", async () => {
    await mount();
    await run("Copy Username", row("Example"));
    expect(services.copy.mock.calls).toEqual([["alice"]]);
    expect(client.getItem).not.toHaveBeenCalled();
  });

  it("turns a failed copy into a toast and stays on the list", async () => {
    await mount();
    client.getTotp.mockRejectedValueOnce(new BwError("bw", "Premium is required."));
    await run("Copy One-Time Code", row("Example"));
    expect(toasts).toEqual([["failure", "Could not copy", "Premium is required."]]);
    expect(services.copy).not.toHaveBeenCalled();
    expect(rows()).toContain("Example");
  });
});

describe("master password reprompt (rule 8)", () => {
  it.each([
    ["Copy Password", "Password"],
    ["Copy One-Time Code", "One-Time Code"],
    ["Copy Notes", "Notes"],
  ])("does not fetch for %s until the password is verified, once per action", async (name, title) => {
    await mount();
    await details("Bank");
    await run(name, row(title));
    expect(navigation.depth()).toBe(3);
    await submit("wrong");
    expect(field().props.error).toBe("Invalid master password.");
    expect(field().props.value).toBe("");
    expect(client.getItem).not.toHaveBeenCalled();
    expect(client.getTotp).not.toHaveBeenCalled();
    expect(services.copy).not.toHaveBeenCalled();
    await submit("correct horse");
    expect(navigation.depth()).toBe(2);
    expect(services.copy).toHaveBeenCalledTimes(1);
    await run(name, row(title));
    expect(navigation.depth()).toBe(3);
    expect(services.copy).toHaveBeenCalledTimes(1);
  });

  it("does not ask to copy the username", async () => {
    await mount();
    await run("Copy Username", row("Bank"));
    expect(navigation.depth()).toBe(1);
    expect(services.copy).toHaveBeenCalledWith("alice");
  });

  it("does not copy if the form was closed while verifying", async () => {
    await mount();
    const pending = deferred();
    client.unlock.mockReturnValue(pending.promise);
    await run("Copy Password", row("Bank"));
    await submit("correct horse");
    await act(async () => navigation.pop());
    await act(async () => pending.resolve());
    await flush();
    expect(client.getItem).not.toHaveBeenCalled();
    expect(services.copy).not.toHaveBeenCalled();
  });
});

describe("opening websites (rule 9)", () => {
  it("offers no open action for androidapp URIs, only copy", async () => {
    await mount();
    expect(actionTitles(row("Mobile only"))).not.toContain("Open Website");
    await details("Mobile only");
    const site = row("Website");
    expect(actionTitles(site)[0]).toBe("Copy URL");
    expect(actionTitles(site)).not.toContain("Open Website");
  });

  it("opens the first web address from the list", async () => {
    await mount();
    await run("Open Website", row("Example"));
    expect(services.openUrl.mock.calls).toEqual([["https://www.example.com/login"]]);
  });
});

describe("sync (rule 10)", () => {
  it("shows progress, reloads the list and reports success", async () => {
    await mount();
    client.listLogins.mockResolvedValue([summary("n", "New")]);
    await run("Sync Vault", row("Example"));
    expect(client.sync).toHaveBeenCalled();
    expect(rows()).toEqual(["New"]);
    expect(toasts.map((t) => t.slice(0, 2))).toEqual([
      ["animated", "Syncing vault..."],
      ["success", "Vault synced"],
    ]);
  });

  it("keeps the list when it fails", async () => {
    await mount();
    client.sync.mockRejectedValueOnce(new BwError("bw", "Server error."));
    await run("Sync Vault", row("Example"));
    expect(rows()).toContain("Example");
    expect(toasts[toasts.length - 1]).toEqual(["failure", "Sync failed", "Server error."]);
  });
});

describe("lock (rule 11)", () => {
  it("locks, stops the server, clears every view and offers to unlock", async () => {
    await mount();
    await details("Example");
    await run("Lock Vault", row("Password"));
    expect(client.lock).toHaveBeenCalled();
    expect(services.stopServer).toHaveBeenCalled();
    expect(services.showHud).toHaveBeenCalledWith("Vault locked");
    expect(navigation.depth()).toBe(1);
    expect(emptyTitle()).toBe("Vault locked");
    expect(rendered()).not.toContain("Example");
    status = "locked";
    await run("Unlock");
    expect(field()).toBeDefined();
  });

  it("still stops an unreachable server and counts that as locked", async () => {
    await mount();
    client.lock.mockRejectedValueOnce(new BwError("unreachable", "Cannot reach bw serve."));
    await run("Lock Vault", row("Example"));
    expect(services.stopServer).toHaveBeenCalled();
    expect(emptyTitle()).toBe("Vault locked");
  });

  it.each([
    ["finds no server", async () => false],
    ["fails", async () => Promise.reject(new Error("bw serve did not stop."))],
  ])("never says locked when lock fails and stopping %s", async (_name, stop) => {
    await mount();
    client.lock.mockRejectedValueOnce(new BwError("unreachable", "Cannot reach bw serve."));
    services.stopServer.mockImplementationOnce(stop);
    await run("Lock Vault", row("Example"));
    expect(rows()).toContain("Example");
    expect(services.showHud).not.toHaveBeenCalled();
    expect(toasts).toEqual([["failure", "Could not lock the vault", "Cannot reach bw serve."]]);
  });
});

describe("lost session (rule 12)", () => {
  it.each(["locked", "not-logged-in", "unreachable"] as const)("clears everything and restarts on %s", async (kind) => {
    await mount();
    await details("Example");
    status = "locked";
    client.getItem.mockRejectedValueOnce(new BwError(kind, "gone"));
    await run("Copy Password", row("Password"));
    expect(navigation.depth()).toBe(1);
    expect(services.connect).toHaveBeenCalledTimes(2);
    expect(field()).toBeDefined();
    expect(rendered()).not.toContain("Example");
  });

  it("restarts when the session is lost during a sync", async () => {
    await mount();
    status = "locked";
    client.sync.mockRejectedValueOnce(new BwError("locked", "Vault is locked."));
    await run("Sync Vault", row("Example"));
    expect(field()).toBeDefined();
    expect(toasts[toasts.length - 1]).toEqual(["failure", "Sync failed", "Vault is locked."]);
  });

  it("restarts and closes the reprompt form when verification loses the session", async () => {
    await mount();
    await run("Copy Password", row("Bank"));
    status = "locked";
    client.unlock.mockRejectedValueOnce(new BwError("unreachable", "gone"));
    await submit("correct horse");
    expect(navigation.depth()).toBe(1);
    expect(services.connect).toHaveBeenCalledTimes(2);
    expect(services.copy).not.toHaveBeenCalled();
  });
});

describe("lost session with two views pushed, and a vanished secret", () => {
  it("pops both the details and the reprompt views", async () => {
    await mount();
    await details("Bank");
    await run("Copy Password", row("Password"));
    status = "locked";
    client.unlock.mockRejectedValueOnce(new BwError("unreachable", "gone"));
    await submit("correct horse");
    expect(navigation.depth()).toBe(1);
    expect(field()).toBeDefined();
  });

  it("copies nothing when the item no longer has the secret", async () => {
    await mount();
    client.getItem.mockResolvedValueOnce({ id: "a", type: 1, name: "Example", login: {} });
    await run("Copy Password", row("Example"));
    expect(services.copy).not.toHaveBeenCalled();
    expect(toasts).toEqual([["failure", "Could not copy", "There is nothing to copy."]]);
  });
});

describe("late results (rule 13)", () => {
  it("ignores a list that arrives after Lock", async () => {
    await mount();
    const late = deferred<LoginSummary[]>();
    client.listLogins.mockReturnValueOnce(late.promise);
    await run("Sync Vault", row("Example"));
    await run("Lock Vault", row("Example"));
    await act(async () => late.resolve([summary("z", "Too late")]));
    await flush();
    expect(emptyTitle()).toBe("Vault locked");
    expect(rows()).toEqual([]);
  });

  it("does not copy a secret that arrives after Lock", async () => {
    await mount();
    const late = deferred<BwItem>();
    client.getItem.mockReturnValueOnce(late.promise);
    await run("Copy Password", row("Example"));
    await run("Lock Vault", row("Example"));
    await act(async () => late.resolve(item));
    await flush();
    expect(services.copy).not.toHaveBeenCalled();
  });

  it("lets the newest copy win", async () => {
    await mount();
    const slow = deferred<BwItem>();
    client.getItem.mockReturnValueOnce(slow.promise);
    await run("Copy Password", row("Example"));
    await run("Copy One-Time Code", row("Example"));
    await act(async () => slow.resolve(item));
    await flush();
    expect(services.copy.mock.calls).toEqual([["987654", { concealed: true }]]);
  });

  it("does nothing with a secret that arrives after unmount", async () => {
    await mount();
    const late = deferred<BwItem>();
    client.getItem.mockReturnValueOnce(late.promise);
    await run("Copy Password", row("Example"));
    await act(async () => renderer.unmount());
    await act(async () => late.resolve(item));
    await flush();
    expect(services.copy).not.toHaveBeenCalled();
  });
});
