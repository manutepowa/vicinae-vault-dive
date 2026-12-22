import { Action, ActionPanel, Icon, Keyboard } from "@vicinae/api";
import type { LoginSummary } from "../lib/bw-client";
import type { Session } from "../lib/session";
import { webUrl } from "../lib/site";
import { useRepromptGate } from "./reprompt";

export function VaultActions({ session }: { session: Session }) {
  return (
    <ActionPanel.Section>
      <Action title="Sync Vault" icon={Icon.ArrowClockwise} shortcut={Keyboard.Shortcut.Common.Refresh} onAction={session.sync} />
      <Action title="Lock Vault" icon={Icon.Lock} shortcut={{ modifiers: ["alt"], key: "l" }} onAction={session.lock} />
    </ActionPanel.Section>
  );
}

/** The actions of one account, shared by the list and the details view. */
export function AccountActions({ session, login }: { session: Session; login: LoginSummary }) {
  const gate = useRepromptGate(session);
  const website = login.uris.map(webUrl).find((url) => url !== null);
  const { username } = login;
  return (
    <>
      <ActionPanel.Section>
        {login.hasPassword && (
          <Action
            title="Copy Password"
            icon={Icon.Key}
            shortcut={{ modifiers: ["alt"], key: "p" }}
            onAction={() => gate(login, () => session.copySecret(login.id, "password"))}
          />
        )}
        {username && (
          <Action
            title="Copy Username"
            icon={Icon.Person}
            shortcut={{ modifiers: ["alt"], key: "u" }}
            onAction={() => session.copyText(username, "Username copied")}
          />
        )}
        {login.hasTotp && (
          <Action
            title="Copy One-Time Code"
            icon={Icon.Clock}
            shortcut={{ modifiers: ["alt"], key: "t" }}
            onAction={() => gate(login, () => session.copySecret(login.id, "totp"))}
          />
        )}
        {website && (
          <Action title="Open Website" icon={Icon.Globe01} shortcut={Keyboard.Shortcut.Common.Open} onAction={() => session.openSite(website)} />
        )}
      </ActionPanel.Section>
      <VaultActions session={session} />
    </>
  );
}
