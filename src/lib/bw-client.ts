import { request } from "node:http";

/** `bw serve` answers 403 to any other Host header. */
export const SERVE_HOST = "localhost:8087";

const LOGIN_TYPE = 1;

export class BwError extends Error {
  constructor(
    readonly kind: "locked" | "not-logged-in" | "unreachable" | "bw",
    message: string,
  ) {
    super(message);
    this.name = "BwError";
  }
}

export interface BwStatus {
  status: "unauthenticated" | "locked" | "unlocked";
  serverUrl?: string;
  userEmail?: string;
  lastSync?: string;
}

/** A full item as bw returns it, passwords included. Unknown fields must survive an update. */
export interface BwItem {
  id: string;
  type: number;
  name: string;
  folderId?: string | null;
  favorite?: boolean;
  reprompt?: number;
  notes?: string | null;
  deletedDate?: string | null;
  login?: {
    username?: string | null;
    password?: string | null;
    totp?: string | null;
    uris?: { uri?: string | null; match?: number | null }[] | null;
  };
  [key: string]: unknown;
}

/** List entry: deliberately holds no password, TOTP seed, note or custom field. */
export interface LoginSummary {
  id: string;
  name: string;
  username: string | null;
  uris: string[];
  folderId: string | null;
  favorite: boolean;
  reprompt: boolean;
  hasPassword: boolean;
  hasTotp: boolean;
  hasNotes: boolean;
}

export interface Folder {
  /** `null` is bw's "No Folder" entry. */
  id: string | null;
  name: string;
}

function toSummary(item: BwItem): LoginSummary {
  return {
    id: item.id,
    name: item.name,
    username: item.login?.username ?? null,
    uris: (item.login?.uris ?? []).flatMap(({ uri }) => (uri ? [uri] : [])),
    folderId: item.folderId ?? null,
    favorite: item.favorite === true,
    reprompt: item.reprompt === 1,
    hasPassword: !!item.login?.password,
    hasTotp: !!item.login?.totp,
    hasNotes: !!item.notes,
  };
}

function toError(message: string): BwError {
  if (message === "Vault is locked.") return new BwError("locked", message);
  if (message === "You are not logged in.") return new BwError("not-logged-in", message);
  return new BwError("bw", message);
}

export type BwClient = ReturnType<typeof createBwClient>;

/** Only Lock is bounded: it must go on to stop the server. A write that times out may still have happened. */
export function createBwClient(socketPath: string, { lockTimeoutMs = 5000 } = {}) {
  /** Errors are built without the request or response bodies: both can carry passwords. */
  function call<T>(method: string, path: string, body?: unknown, timeout?: number): Promise<T> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string | number> = { Host: SERVE_HOST };
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(payload);
    }
    return new Promise((resolve, reject) => {
      const failed = (error: NodeJS.ErrnoException) =>
        reject(new BwError("unreachable", `Cannot reach bw serve (${error.code ?? "connection error"}).`));
      const outgoing = request({ socketPath, method, path, headers, timeout }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", failed);
        response.on("end", () => {
          let answer: { success?: boolean; message?: unknown; data?: unknown } | null = null;
          try {
            answer = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            // The parser's message quotes the body; report a fixed one below.
          }
          if (answer?.success === true) resolve(answer.data as T);
          else if (typeof answer?.message === "string") reject(toError(answer.message));
          else reject(new BwError("bw", `Unexpected response from bw serve (HTTP ${response.statusCode}).`));
        });
      });
      outgoing.on("timeout", () => outgoing.destroy(Object.assign(new Error(), { code: "ETIMEDOUT" })));
      outgoing.on("error", failed);
      outgoing.end(payload);
    });
  }

  const item = (id: string) => `/object/item/${encodeURIComponent(id)}`;

  return {
    status: async () => (await call<{ template: BwStatus }>("GET", "/status")).template,
    /** The response carries the session key; it is dropped here. */
    unlock: async (password: string): Promise<void> => {
      await call("POST", "/unlock", { password });
    },
    lock: async (): Promise<void> => {
      await call("POST", "/lock", undefined, lockTimeoutMs);
    },
    sync: async (): Promise<void> => {
      await call("POST", "/sync");
    },
    listLogins: async (): Promise<LoginSummary[]> => {
      const { data } = await call<{ data: BwItem[] }>("GET", "/list/object/items");
      return data.filter((entry) => entry.type === LOGIN_TYPE && !entry.deletedDate).map(toSummary);
    },
    getItem: (id: string) => call<BwItem>("GET", item(id)),
    getTotp: async (id: string) => (await call<{ data: string }>("GET", `/object/totp/${encodeURIComponent(id)}`)).data,
    createItem: (values: Omit<BwItem, "id">) => call<BwItem>("POST", "/object/item", values),
    /** Replaces the whole object, so pass the complete item. */
    updateItem: (id: string, values: BwItem) => call<BwItem>("PUT", item(id), values),
    trashItem: async (id: string): Promise<void> => {
      await call("DELETE", item(id));
    },
    listFolders: async (): Promise<Folder[]> => {
      const { data } = await call<{ data: Folder[] }>("GET", "/list/object/folders");
      return data.map(({ id, name }) => ({ id, name }));
    },
  };
}
