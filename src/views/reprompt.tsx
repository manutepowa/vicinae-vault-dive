import { useNavigation } from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import type { LoginSummary } from "../lib/bw-client";
import type { Session } from "../lib/session";
import { PasswordForm } from "./password-form";
import { useCloseOnSessionEnd } from "./use-session";

/** Runs `action` at once, or after the master password is verified for a `reprompt` login. */
export function useRepromptGate(session: Session) {
  const { push } = useNavigation();
  return (login: LoginSummary, action: () => void) => {
    if (login.reprompt) push(<RepromptForm session={session} onVerified={action} />);
    else action();
  };
}

function RepromptForm({ session, onVerified }: { session: Session; onVerified: () => void }) {
  const { pop } = useNavigation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const running = useRef(false);
  const mounted = useRef(true);
  useCloseOnSessionEnd(session);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = async (password: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    const result = await session.verify(password);
    running.current = false;
    // Closing the form cancels the action.
    if (!mounted.current) return;
    setBusy(false);
    setError(result.error);
    if (result.ok) {
      pop();
      onVerified();
    }
  };

  return <PasswordForm submitTitle="Verify" busy={busy} error={error} onSubmit={submit} />;
}
