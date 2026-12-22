import { describe, expect, it } from "vitest";
import type { BwItem } from "../src/lib/bw-client";
import { applyLoginForm, changedElsewhere, formValues, newLoginItem, type LoginFormValues } from "../src/lib/login-form";

const full = (): BwItem => ({
  object: "item",
  id: "a",
  organizationId: "org-1",
  collectionIds: ["col-1", "col-2"],
  folderId: "f1",
  type: 1,
  reprompt: 1,
  name: "Example",
  notes: "line one\nline two",
  favorite: true,
  fields: [
    { name: "account", value: "42", type: 0 },
    { name: "pin", value: "hidden-pin", type: 1 },
  ],
  login: {
    fido2Credentials: [{ credentialId: "cred-1", keyValue: "key-1", rpId: "example.com" }],
    uris: [
      { match: 0, uri: "https://one.example.com", uriChecksum: "sum-1" },
      { match: 3, uri: "https://two.example.com" },
    ],
    username: "alice",
    password: "old-password",
    totp: "old-seed",
    passwordRevisionDate: null,
  } as BwItem["login"],
  passwordHistory: [{ lastUsedDate: "2025-01-01T00:00:00.000Z", password: "older-password" }],
  revisionDate: "2026-01-01T00:00:00.000Z",
  somethingNew: { kept: true },
});

const save = (change: Partial<LoginFormValues>) => {
  const opened = formValues(full());
  return applyLoginForm(full(), opened, { ...opened, ...change });
};

describe("formValues", () => {
  it("holds only the fields the form shows, with password and key blank", () => {
    expect(formValues(full())).toStrictEqual({
      name: "Example",
      username: "alice",
      password: "",
      totp: "",
      websites: "https://one.example.com\nhttps://two.example.com",
      folderId: "f1",
      notes: "line one\nline two",
    });
  });
});

describe("applyLoginForm (rule 5)", () => {
  it("sends the item unchanged when nothing changed", () => {
    expect(save({})).toStrictEqual(full());
  });

  it("changes only the username", () => {
    const expected = full();
    expected.login!.username = "bob";
    expect(save({ username: "bob" })).toStrictEqual(expected);
  });

  it("changes only the password, exactly as typed", () => {
    const expected = full();
    expected.login!.password = "  new password ";
    expect(save({ password: "  new password " })).toStrictEqual(expected);
  });

  it("keeps each remaining website's match and keys when lines are removed and reordered", () => {
    const expected = full();
    const [one, two] = expected.login!.uris!;
    expected.login!.uris = [two, one];
    expect(save({ websites: "https://two.example.com\n\n  https://one.example.com  " })).toStrictEqual(expected);

    expected.login!.uris = [two, { uri: "https://new.example.com", match: null }];
    expect(save({ websites: "https://two.example.com\nhttps://new.example.com" })).toStrictEqual(expected);
  });

  it("changes name, folder, notes and key, using null for cleared values", () => {
    const expected = full();
    Object.assign(expected, { name: "New", folderId: null, notes: null });
    Object.assign(expected.login!, { username: null, totp: "new-seed", uris: [] });
    expect(save({ name: "New", folderId: "", notes: "", username: "", totp: "new-seed", websites: "" })).toStrictEqual(expected);
  });

  it("keeps notes the text area only normalized", () => {
    const item = { ...full(), notes: "one\r\ntwo\u00a0three" };
    const opened = formValues(item);
    const next = applyLoginForm(item, opened, { ...opened, username: "bob", notes: "one\ntwo three" });
    expect(next.notes).toBe("one\r\ntwo\u00a0three");
    expect(next.login?.username).toBe("bob");
    expect(applyLoginForm(item, opened, { ...opened, notes: "one two three" }).notes).toBe("one two three");
  });

  it("applies the change to the item as it is now, not as it was when the form opened", () => {
    const opened = formValues(full());
    const now = { ...full(), name: "Renamed elsewhere" };
    expect(applyLoginForm(now, opened, { ...opened, username: "bob" }).name).toBe("Renamed elsewhere");
  });
});

describe("changedElsewhere", () => {
  const opened = formValues(full());
  const now = full();
  now.login!.uris!.push({ uri: "https://three.example.com", match: 3 });

  it("is true when a field the user edited also changed in the vault", () => {
    expect(changedElsewhere(now, opened, { ...opened, websites: `${opened.websites}\nhttps://four.example.com` })).toBe(true);
  });

  it("is false when both changed the field to the same value", () => {
    expect(changedElsewhere({ ...full(), name: "Same" }, opened, { ...opened, name: "Same" })).toBe(false);
  });

  it("is false when the user edited other fields, or nothing changed in the vault", () => {
    expect(changedElsewhere(now, opened, { ...opened, username: "bob", password: "new" })).toBe(false);
    expect(changedElsewhere(full(), opened, { ...opened, websites: "https://four.example.com" })).toBe(false);
  });
});

describe("newLoginItem (rule 6)", () => {
  const blank = { name: "Site", username: "", password: "", totp: "", websites: "", folderId: "", notes: "" };

  it("uses null for blank optional values", () => {
    expect(newLoginItem(blank)).toStrictEqual({
      type: 1,
      name: "Site",
      notes: null,
      folderId: null,
      favorite: false,
      reprompt: 0,
      fields: [],
      login: { username: null, password: null, totp: null, uris: [] },
    });
  });

  it("carries the typed values, password and key untrimmed", () => {
    const item = newLoginItem({ ...blank, password: " p ", totp: " k ", websites: "a.com\n b.com \n", folderId: "f1" });
    expect(item.folderId).toBe("f1");
    expect(item.login).toStrictEqual({
      username: null,
      password: " p ",
      totp: " k ",
      uris: [
        { uri: "a.com", match: null },
        { uri: "b.com", match: null },
      ],
    });
  });
});
