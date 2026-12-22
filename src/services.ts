/// <reference path="../vicinae-env.d.ts" />
import {
  Alert,
  Clipboard,
  closeMainWindow,
  confirmAlert,
  getPreferenceValues,
  open,
  openExtensionPreferences,
  showHUD,
  showToast,
  Toast,
} from "@vicinae/api";
import { createBwClient, type BwClient } from "./lib/bw-client";
import { resolveBwPath } from "./lib/bw-path";
import { createBwServer } from "./lib/bw-server";

export type ToastKind = "animated" | "success" | "failure";

/** Side effects used by the views, passed explicitly as props so tests can replace them. */
export interface Services {
  /** A client for a running `bw serve`, starting it if needed. */
  connect: () => Promise<BwClient>;
  /** Ends `bw serve`; false if there was none to end. */
  stopServer: () => Promise<boolean>;
  copy: (text: string, options?: { concealed: boolean }) => Promise<void>;
  /** Opens a web address and closes the launcher. */
  openUrl: (url: string) => Promise<void>;
  /** Closes the launcher and shows a HUD. */
  showHud: (title: string) => Promise<void>;
  openPreferences: () => Promise<void>;
  /** Asks before a destructive action; false if cancelled or dismissed. */
  confirm: (options: { title: string; message: string; confirmTitle: string }) => Promise<boolean>;
  /** Shows a toast and returns a function that updates it. */
  toast: (kind: ToastKind, title: string, message?: string) => Promise<(kind: ToastKind, title: string, message?: string) => void>;
}

const TOAST_STYLES = {
  animated: Toast.Style.Animated,
  success: Toast.Style.Success,
  failure: Toast.Style.Failure,
} as const;

let server: ReturnType<typeof createBwServer> | undefined;

export const defaultServices: Services = {
  async connect() {
    const { bwPath: preference } = getPreferenceValues<Preferences>();
    server = createBwServer({ bwPath: await resolveBwPath({ preference }) });
    return createBwClient(await server.ensure());
  },
  stopServer: async () => (await server?.stop()) ?? false,
  copy: (text, options) => Clipboard.copy(text, options),
  async openUrl(url) {
    await open(url);
    await closeMainWindow();
  },
  showHud: (title) => showHUD(title),
  openPreferences: () => openExtensionPreferences(),
  confirm: ({ title, message, confirmTitle }) =>
    confirmAlert({ title, message, primaryAction: { title: confirmTitle, style: Alert.ActionStyle.Destructive } }),
  async toast(kind, title, message) {
    const toast = await showToast({ style: TOAST_STYLES[kind], title, message });
    return (nextKind, nextTitle, nextMessage) => {
      // The message setter does not redraw on its own, so it goes first.
      toast.message = nextMessage;
      toast.style = TOAST_STYLES[nextKind];
      toast.title = nextTitle;
    };
  },
};
