import type { Services } from "../services";
import { BwError, type BwClient, type Folder, type LoginSummary } from "./bw-client";
import { createLatestGuard } from "./latest";

export type SecretField = "password" | "totp" | "notes";

export type Phase =
  | { name: "starting" }
  | { name: "unlock"; busy: boolean; error?: string }
  | { name: "list" }
  | { name: "error"; message: string }
  | { name: "locked" };

export interface SessionState {
  phase: Phase;
  logins: LoginSummary[];
  folders: Folder[];
  /** Changes whenever the session ends or restarts; views pushed before that must close. */
  epoch: number;
}

const COPIED: Record<SecretField, string> = {
  password: "Password copied",
  totp: "One-time code copied",
  notes: "Notes copied",
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isSessionLost = (error: unknown) => error instanceof BwError && error.kind !== "bw";

/**
 * State and flows behind the views. A plain store rather than component state because pushed views
 * are rendered outside the root view's tree and only see what they can subscribe to.
 */
export function createSession(services: Services) {
  let state: SessionState = { phase: { name: "starting" }, logins: [], folders: [], epoch: 0 };
  let client: BwClient;
  let disposed = false;
  let locking = false;
  /** Start, unlock, sync and lock: only the newest may change state. */
  const flow = createLatestGuard();
  const copies = createLatestGuard();
  const listeners = new Set<() => void>();

  const set = (patch: Partial<SessionState>) => {
    if (disposed) return;
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const cleared = () => ({ logins: [], folders: [], epoch: state.epoch + 1 });

  async function load(token: number): Promise<void> {
    const [logins, folders] = await Promise.all([client.listLogins(), client.listFolders()]);
    if (flow.isCurrent(token)) set({ logins, folders, phase: { name: "list" } });
  }

  const setupError = (error: unknown): Phase => {
    const hint = error instanceof BwError && error.kind === "not-logged-in" ? " Run `bw login` in a terminal, then retry." : "";
    return { name: "error", message: `${messageOf(error)}${hint}` };
  };

  async function start(): Promise<void> {
    disposed = false;
    copies.invalidate();
    const token = flow.next();
    set({ ...cleared(), phase: { name: "starting" } });
    try {
      const connected = await services.connect();
      if (!flow.isCurrent(token)) return;
      client = connected;
      const { status } = await client.status();
      if (!flow.isCurrent(token)) return;
      if (status === "unauthenticated") throw new BwError("not-logged-in", "You are not logged in.");
      if (status === "locked") set({ phase: { name: "unlock", busy: false } });
      else await load(token);
    } catch (error) {
      if (flow.isCurrent(token)) set({ phase: setupError(error) });
    }
  }

  async function unlock(password: string): Promise<void> {
    if (state.phase.name !== "unlock" || state.phase.busy) return;
    const token = flow.next();
    set({ phase: { name: "unlock", busy: true } });
    try {
      await client.unlock(password);
    } catch (error) {
      if (!flow.isCurrent(token)) return;
      if (isSessionLost(error)) return start();
      return set({ phase: { name: "unlock", busy: false, error: messageOf(error) } });
    }
    if (!flow.isCurrent(token)) return;
    set({ phase: { name: "starting" } });
    try {
      await load(token);
    } catch (error) {
      if (flow.isCurrent(token)) set({ phase: setupError(error) });
    }
  }

  /** Master password check for one action on a `reprompt` login. */
  async function verify(password: string): Promise<{ ok: boolean; error?: string }> {
    const { epoch } = state;
    try {
      await client.unlock(password);
      return { ok: !disposed && state.epoch === epoch };
    } catch (error) {
      if (disposed || state.epoch !== epoch) return { ok: false };
      if (!isSessionLost(error)) return { ok: false, error: messageOf(error) };
      void start();
      return { ok: false };
    }
  }

  async function sync(): Promise<void> {
    if (locking) return;
    const token = flow.next();
    const update = await services.toast("animated", "Syncing vault...");
    try {
      await client.sync();
      await load(token);
      if (flow.isCurrent(token)) update("success", "Vault synced");
    } catch (error) {
      if (!flow.isCurrent(token)) return;
      update("failure", "Sync failed", messageOf(error));
      if (isSessionLost(error)) await start();
    }
  }

  async function lock(): Promise<void> {
    if (locking) return;
    locking = true;
    flow.invalidate();
    copies.invalidate();
    let locked = false;
    let failure = "";
    try {
      await client.lock();
      locked = true;
    } catch (error) {
      failure = messageOf(error);
    }
    // Ending the server drops the key even when the lock request failed.
    try {
      if (await services.stopServer()) locked = true;
    } catch (error) {
      failure ||= messageOf(error);
    }
    locking = false;
    if (!locked) {
      await services.toast("failure", "Could not lock the vault", failure);
      return;
    }
    set({ ...cleared(), phase: { name: "locked" } });
    await services.showHud("Vault locked");
  }

  /** Runs a copy; nothing happens if the session ended or a newer copy started meanwhile. */
  async function copy(read: () => Promise<string | null | undefined>, hud: string, concealed: boolean): Promise<void> {
    if (locking) return;
    const token = copies.next();
    const { epoch } = state;
    const current = () => !disposed && state.epoch === epoch && copies.isCurrent(token);
    try {
      const value = await read();
      if (!current()) return;
      if (!value) throw new BwError("bw", "There is nothing to copy.");
      await (concealed ? services.copy(value, { concealed: true }) : services.copy(value));
      await services.showHud(hud);
    } catch (error) {
      if (!current()) return;
      if (isSessionLost(error)) return start();
      // Only bw's own messages: an unknown error could quote what was being copied.
      await services.toast("failure", "Could not copy", error instanceof BwError ? error.message : undefined);
    }
  }

  return {
    services,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start,
    unlock,
    verify,
    sync,
    lock,
    dispose() {
      disposed = true;
      flow.invalidate();
      copies.invalidate();
    },
    copyText: (text: string, hud: string) => copy(async () => text, hud, false),
    /** The secret is fetched now and only passes through to the clipboard. */
    copySecret: (id: string, field: SecretField) =>
      copy(
        async () => {
          if (field === "totp") return client.getTotp(id);
          const item = await client.getItem(id);
          return field === "password" ? item.login?.password : item.notes;
        },
        COPIED[field],
        true,
      ),
    async openSite(url: string): Promise<void> {
      try {
        await services.openUrl(url);
      } catch (error) {
        await services.toast("failure", "Could not open the website", messageOf(error));
      }
    },
  };
}

export type Session = ReturnType<typeof createSession>;
