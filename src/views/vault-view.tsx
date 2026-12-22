import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import { useEffect, useState } from "react";
import type { Session, SessionState } from "../lib/session";
import { createSession } from "../lib/session";
import { hostname } from "../lib/site";
import type { Services } from "../services";
import { AccountActions, VaultActions } from "./account-actions";
import { DetailsView } from "./details-view";
import { PasswordForm } from "./password-form";
import { useSession } from "./use-session";

/** Root view: switches on the session's state instead of pushing screens. */
export function VaultView({ services }: { services: Services }) {
  const [session] = useState(() => createSession(services));
  const state = useSession(session);
  useEffect(() => {
    void session.start();
    return session.dispose;
  }, [session]);

  const { phase } = state;
  switch (phase.name) {
    case "starting":
      return <List isLoading />;
    case "unlock":
      return <PasswordForm submitTitle="Unlock" busy={phase.busy} error={phase.error} onSubmit={session.unlock} />;
    case "error":
      return <SetupScreen session={session} message={phase.message} />;
    case "locked":
      return (
        <List>
          <List.EmptyView
            icon={Icon.Lock}
            title="Vault locked"
            actions={
              <ActionPanel>
                <Action title="Unlock" icon={Icon.LockUnlocked} onAction={session.start} />
              </ActionPanel>
            }
          />
        </List>
      );
    case "list":
      return <LoginList session={session} state={state} />;
  }
}

function SetupScreen({ session, message }: { session: Session; message: string }) {
  const { services } = session;
  return (
    <List>
      <List.EmptyView
        icon={Icon.Warning}
        title="Vault Dive cannot start"
        description={message}
        actions={
          <ActionPanel>
            <Action title="Retry" icon={Icon.ArrowClockwise} onAction={session.start} />
            <Action title="Open Extension Preferences" icon={Icon.Cog} onAction={services.openPreferences} />
            <Action title="Copy `bw login` Command" icon={Icon.CopyClipboard} onAction={() => session.copyText("bw login", "Command copied")} />
          </ActionPanel>
        }
      />
    </List>
  );
}

function LoginList({ session, state }: { session: Session; state: SessionState }) {
  const { push } = useNavigation();
  return (
    <List filtering searchBarPlaceholder="Search logins...">
      <List.EmptyView
        icon={Icon.MagnifyingGlass}
        title="No logins found"
        actions={
          <ActionPanel>
            <VaultActions session={session} />
          </ActionPanel>
        }
      />
      {state.logins.map((login) => {
        const folder = state.folders.find((entry) => entry.id !== null && entry.id === login.folderId);
        return (
          <List.Item
            key={login.id}
            id={login.id}
            icon={Icon.Key}
            title={login.name}
            subtitle={login.username ?? undefined}
            keywords={[login.username, ...login.uris.map(hostname)].filter((word): word is string => !!word)}
            accessories={folder ? [{ text: folder.name }] : []}
            actions={
              <ActionPanel>
                <Action title="Show Details" icon={Icon.Eye} onAction={() => push(<DetailsView session={session} id={login.id} />)} />
                <AccountActions session={session} login={login} />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
