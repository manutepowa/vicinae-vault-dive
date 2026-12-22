import type { BwItem } from "./bw-client";

export interface LoginFormValues {
  name: string;
  username: string;
  password: string;
  totp: string;
  /** One website per line. */
  websites: string;
  /** Empty for "No Folder". */
  folderId: string;
  notes: string;
}

export const EMPTY_VALUES: LoginFormValues = { name: "", username: "", password: "", totp: "", websites: "", folderId: "", notes: "" };

type Uri = { uri?: string | null; match?: number | null };

/** What the edit form opens with. The password and authenticator key stay out of it. */
export function formValues(item: BwItem): LoginFormValues {
  return {
    ...EMPTY_VALUES,
    name: item.name,
    username: item.login?.username ?? "",
    websites: (item.login?.uris ?? []).flatMap(({ uri }) => (uri ? [uri] : [])).join("\n"),
    folderId: item.folderId ?? "",
    notes: item.notes ?? "",
  };
}

/** A line that was already there keeps its entry, with its `match` and any other key. */
function toUris(websites: string, existing: Uri[]): Uri[] {
  const unused = [...existing];
  return websites
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const index = unused.findIndex((entry) => entry.uri?.trim() === line);
      return index < 0 ? { uri: line, match: null } : unused.splice(index, 1)[0];
    });
}

export function newLoginItem(values: LoginFormValues): Omit<BwItem, "id"> {
  return {
    type: 1,
    name: values.name,
    notes: values.notes || null,
    folderId: values.folderId || null,
    favorite: false,
    reprompt: 0,
    fields: [],
    login: {
      username: values.username || null,
      password: values.password || null,
      totp: values.totp || null,
      uris: toUris(values.websites, []),
    },
  };
}

/** Vicinae's text area rewrites these characters by itself, which is not an edit by the user. */
const normalize = (text: string) => text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");

const differs = (key: keyof LoginFormValues, a: LoginFormValues, b: LoginFormValues) => normalize(a[key]) !== normalize(b[key]);

/** True if saving would overwrite a change made to the same field since the form opened. */
export function changedElsewhere(current: BwItem, opened: LoginFormValues, values: LoginFormValues): boolean {
  const now = formValues(current);
  // The current password and key are not in `now`, so a change to those cannot be detected.
  return (Object.keys(opened) as (keyof LoginFormValues)[]).some(
    (key) => differs(key, values, opened) && differs(key, now, opened) && differs(key, now, values),
  );
}

/**
 * `bw edit` replaces the whole object, so this starts from the complete current item and touches only
 * what differs from what the form opened with. A blank password or key is therefore left alone.
 */
export function applyLoginForm(current: BwItem, opened: LoginFormValues, values: LoginFormValues): BwItem {
  const changed = (key: keyof LoginFormValues) => differs(key, values, opened);
  const next: BwItem = { ...current };
  if (changed("name")) next.name = values.name;
  if (changed("folderId")) next.folderId = values.folderId || null;
  if (changed("notes")) next.notes = values.notes || null;

  if ((["username", "password", "totp", "websites"] as const).some(changed)) {
    const login = { ...current.login };
    if (changed("username")) login.username = values.username || null;
    if (changed("password")) login.password = values.password;
    if (changed("totp")) login.totp = values.totp;
    if (changed("websites")) login.uris = toUris(values.websites, login.uris ?? []);
    next.login = login;
  }
  return next;
}
