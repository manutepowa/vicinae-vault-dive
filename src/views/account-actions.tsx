import { Action, ActionPanel, Icon, Keyboard, useNavigation } from "@vicinae/api";
import type { LoginSummary } from "../lib/bw-client";
import type { Session } from "../lib/session";
import { webUrl } from "../lib/site";
import { LoginForm } from "./login-form";
import { useRepromptGate } from "./reprompt";

export function VaultActions({ session }: { session: Session }) {
  const { push } = useNavigation();
  return (
    <ActionPanel.Section>
      <Action
        title="New Login"
        icon={Icon.Plus}
        shortcut={Keyboard.Shortcut.Common.New}
        onAction={() => push(<LoginForm session={session} />)}
      />
      <Action title="Sync Vault" icon={Icon.ArrowClockwise} shortcut={Keyboard.Shortcut.Common.Refresh} onAction={session.sync} />
      <Action title="Lock Vault" icon={Icon.Lock} shortcut={{ modifiers: ["alt"], key: "l" }} onAction={session.lock} />
    </ActionPanel.Section>
  );
}

/** The actions of one account, shared by the list and the details view. */
export function AccountActions({ session, login, onTrashed }: { session: Session; login: LoginSummary; onTrashed?: () => void }) {
  const gate = useRepromptGate(session);
  const { push } = useNavigation();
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
      <ActionPanel.Section>
        <Action
          title="Edit Login"
          icon={Icon.Pencil}
          shortcut={Keyboard.Shortcut.Common.Edit}
          onAction={() => gate(login, () => push(<LoginForm session={session} id={login.id} />))}
        />
        <Action
          title="Move to Trash"
          icon={Icon.Trash}
          style="destructive"
          shortcut={Keyboard.Shortcut.Common.Remove}
          onAction={() =>
            gate(login, async () => {
              if (await session.trash(login)) onTrashed?.();
            })
          }
        />
      </ActionPanel.Section>
      <VaultActions session={session} />
    </>
  );
}
