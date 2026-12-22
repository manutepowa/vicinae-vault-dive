# Vault Dive (Vicinae extension)

Adds one command, **Vault Dive**, to [Vicinae](https://vicinae.com) on Linux to search and manage
your [Bitwarden](https://bitwarden.com) logins through the official
[`bw` CLI](https://bitwarden.com/help/cli/):

1. Unlock the vault with your master password.
2. Search logins by name, username or website.
3. Press **Enter** to see a login's fields and copy the one you need, or open the action panel to
   copy, edit or trash it directly.

It handles logins only: cards, identities and secure notes are not listed.

This is an unofficial project, not affiliated with Bitwarden.

## Install locally

Requirements: Vicinae running (developed against 0.31.2), Node.js ≥ 18 with npm, `flock` (util-linux,
present on most distributions) and the Bitwarden CLI, logged in once from a terminal:

```bash
npm install -g @bitwarden/cli
bw login
```

Then, from a clone of this repository:

```bash
npm install
npm test            # optional
npm run build       # = vici build
```

`npm run build` writes the extension to `~/.local/share/vicinae/extensions/vault-dive`
(`$XDG_DATA_HOME/vicinae/extensions/…`). Vicinae scans that directory when its server starts, so
restart it after the first install:

```bash
systemctl --user restart vicinae.service   # if Vicinae runs as a user service
# or: vicinae server --replace
```

`bw` is looked up in `PATH`, `~/.local/bin` and fnm's default Node version. If it is somewhere else,
set **Bitwarden CLI path** in the extension preferences.

Development mode with live reload: `npm run dev` (= `vici develop`, Vicinae must be running).

Uninstall: lock the vault, then `rm -rf ~/.local/share/vicinae/extensions/vault-dive`.

## Use

Open Vicinae, type `Vault Dive` and press **Enter**.

| Key | Where | Effect |
| --- | --- | --- |
| type | list | Filter by name, username or website. |
| **Enter** | list | Show the login's details. |
| **Enter** | details | Copy the selected field, or open the selected website. |
| Alt+P | list or details | Copy the password. |
| Alt+U | list or details | Copy the username. |
| Alt+T | list or details | Copy the one-time code (TOTP). |
| Ctrl+O | list or details | Open the website. |
| Ctrl+N | list or details | Create a login. |
| Ctrl+E | list or details | Edit the login. |
| Ctrl+X | list or details | Move the login to the trash, after confirmation. |
| Ctrl+R | list or details | Sync the vault with the server. |
| Alt+L | list or details | Lock the vault. |

The Ctrl shortcuts are Vicinae's defaults for those generic actions and follow your own keybinds.

### Open the actions with Alt+A

The key that opens the action panel belongs to Vicinae (**Ctrl+B** by default), so an extension
cannot change it. To use **Alt+A**, set it in Vicinae's settings, or in
`~/.config/vicinae/settings.json`:

```json
{
  "keybinds": {
    "toggle-action-panel": "alt+A"
  }
}
```

### Editing

- The current password and authenticator key are never shown. Leave them blank to keep them, which
  also means the form cannot remove them; use a Bitwarden app for that.
- Only the fields you change are modified. Passkeys, custom fields and website match rules are kept.
- If a field you edited was also changed elsewhere meanwhile, nothing is saved and you are asked to
  reopen the form.
- Trashed logins can be restored from Bitwarden's trash.

## Security

- **Session** — the vault stays unlocked until you choose **Lock Vault** or log out of `bw`. There is
  no timer, and closing the Vicinae window does not lock it.
- **Transport** — the extension runs `bw serve` on a Unix socket in `$XDG_RUNTIME_DIR/vault-dive/`,
  a directory only your user can enter. No TCP port is opened. While the vault is unlocked, other
  programs running as your user can reach that socket. Locking also stops the server.
- **Master password** — sent only through that socket; never in arguments, environment variables or
  files.
- **Secrets** — the list holds names, usernames, websites and folders. Passwords, codes and notes are
  requested when you use them, and are not written to Vicinae's storage, logs or notifications.
- **Master password re-prompt** — logins with that Bitwarden option ask for it before copying a
  secret, editing or trashing. The setting is read when the list loads or syncs.

### Clipboard limits

- Secrets are copied as *concealed*, which keeps them out of Vicinae's clipboard history. Other
  clipboard managers may still record them.
- On GNOME, this needs a Vicinae GNOME extension with concealed copies (1.8.1 has them). With an older
  one, Vicinae copies the secret normally, so it can end up in the history.
- The clipboard is **not cleared automatically**: a copied secret stays until something replaces it.
- There is no paste action, because Vicinae cannot paste a value as concealed.

## How it works

`src/lib/bw-path.ts` finds the CLI, `bw-server.ts` starts and stops `bw serve`, and `bw-client.ts`
talks to its HTTP API over the socket. `session.ts` holds the unlock, copy, save and lock flows and
discards results that arrive late, for example after locking. `login-form.ts` builds the item to
save: `bw` replaces the whole item on every edit, so it starts from the complete current one and
changes only what you edited. The views are in `src/views/`.

## Tests

`npm test` runs Vitest against a fake `bw` (`test/fake-bw.ts`), never your vault.
`npm run typecheck` and `npm run lint` (manifest) are also available.

## License

[MIT](LICENSE)
