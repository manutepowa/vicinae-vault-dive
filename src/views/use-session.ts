import { useNavigation } from "@vicinae/api";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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

/** False once the view is closed, so late results do not pop or update another one. */
export function useMounted(): { readonly current: boolean } {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
