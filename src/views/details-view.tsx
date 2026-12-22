import { Action, ActionPanel, Icon, List, useNavigation } from "@vicinae/api";
import type { ReactNode } from "react";
import type { LoginSummary } from "../lib/bw-client";
import type { Session } from "../lib/session";
import { webUrl } from "../lib/site";
import { AccountActions } from "./account-actions";
import { useRepromptGate } from "./reprompt";
import { useCloseOnSessionEnd, useMounted, useSession } from "./use-session";

/** One row per field, rendered from the summary: no secret is fetched to show it. */
export function DetailsView({ session, id }: { session: Session; id: string }) {
  const { logins } = useSession(session);
  useCloseOnSessionEnd(session);
  const { pop } = useNavigation();
  const mounted = useMounted();
  const onTrashed = () => {
    if (mounted.current) pop();
  };
  const login = logins.find((entry) => entry.id === id);
  return (
    <List navigationTitle={login?.name} searchBarPlaceholder="Search fields...">
      {login && (
        <List.EmptyView
          icon={Icon.Key}
          title="Nothing to show"
          actions={
            <ActionPanel>
              <AccountActions session={session} login={login} onTrashed={onTrashed} />
            </ActionPanel>
          }
        />
      )}
      {login && <Fields session={session} login={login} onTrashed={onTrashed} />}
    </List>
  );
}

function Fields({ session, login, onTrashed }: { session: Session; login: LoginSummary; onTrashed: () => void }) {
  const gate = useRepromptGate(session);
  const { username } = login;

  const row = (key: string, title: string, subtitle: string, icon: string, primary: ReactNode) => (
    <List.Item
      key={key}
      id={key}
      title={title}
      subtitle={subtitle}
      icon={icon}
      actions={
        <ActionPanel>
          <ActionPanel.Section>{primary}</ActionPanel.Section>
          <AccountActions session={session} login={login} onTrashed={onTrashed} />
        </ActionPanel>
      }
    />
  );
  const secret = (title: string, field: "password" | "totp" | "notes", actionTitle: string) => (
    <Action title={actionTitle} icon={Icon.CopyClipboard} onAction={() => gate(login, () => session.copySecret(login.id, field))} />
  );

  return (
    <>
      {username &&
        row(
          "username",
          "Username",
          username,
          Icon.Person,
          <Action title="Copy Username" icon={Icon.CopyClipboard} onAction={() => session.copyText(username, "Username copied")} />,
        )}
      {login.hasPassword && row("password", "Password", "••••••••", Icon.Key, secret("Password", "password", "Copy Password"))}
      {login.hasTotp && row("totp", "One-Time Code", "••••••", Icon.Clock, secret("One-Time Code", "totp", "Copy One-Time Code"))}
      {login.uris.map((uri, index) => {
        const url = webUrl(uri);
        return row(
          `site-${index}`,
          "Website",
          uri,
          Icon.Globe01,
          <>
            {url && <Action title="Open Website" icon={Icon.Globe01} onAction={() => session.openSite(url)} />}
            <Action title="Copy URL" icon={Icon.CopyClipboard} onAction={() => session.copyText(uri, "URL copied")} />
          </>,
        );
      })}
      {login.hasNotes && row("notes", "Notes", "Hidden", Icon.BlankDocument, secret("Notes", "notes", "Copy Notes"))}
    </>
  );
}
