import { useNavigation } from "@vicinae/api";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Session, SessionState } from "../lib/session";

export function useSession(session: Session): SessionState {
  return useSyncExternalStore(session.subscribe, session.snapshot);
}

/** For pushed views: each one pops itself when the session it was opened in ends. */
export function useCloseOnSessionEnd(session: Session): void {
  const [opened] = useState(() => session.snapshot().epoch);
  const { epoch } = useSession(session);
  const { pop } = useNavigation();
  const ended = epoch !== opened;
  useEffect(() => {
    if (ended) pop();
  }, [ended]);
}
