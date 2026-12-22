/**
 * Minimal stand-in for `@vicinae/api` used by UI tests. Pushed views are appended to a stack, every entry
 * stays mounted, and pop removes only the top. Components render to plain host nodes so tests can inspect
 * them and trigger actions.
 */
import React, { createContext, useContext, useState, type ReactNode } from "react";
import { vi } from "vitest";

type Nav = { push: (node: ReactNode) => void; pop: () => void };
const NavContext = createContext<Nav | null>(null);

export const useNavigation = (): Nav => {
  const nav = useContext(NavContext);
  if (!nav) throw new Error("useNavigation outside of NavigationProvider");
  return nav;
};

export let navigation: Nav & { depth: () => number } = null as never;

export function NavigationProvider({ root }: { root: ReactNode }) {
  const [stack, setStack] = useState<ReactNode[]>([root]);
  const nav: Nav = {
    push: (node) => setStack((s) => [...s, node]),
    pop: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
  };
  navigation = { ...nav, depth: () => stack.length };
  return (
    <NavContext.Provider value={nav}>
      {stack.map((node, i) => React.createElement("view", { key: i, index: i }, node))}
    </NavContext.Provider>
  );
}

const host =
  (type: string) =>
  ({ children, actions, ...props }: { children?: ReactNode; actions?: ReactNode; [k: string]: unknown }) =>
    React.createElement(type, props, children as ReactNode, actions);

const ListBase = host("list") as any;
ListBase.Item = host("item");
ListBase.EmptyView = host("empty");
export const List = ListBase;

const FormBase = host("form") as any;
FormBase.PasswordField = host("password-field");
FormBase.TextField = host("text-field");
FormBase.TextArea = host("text-area");
FormBase.Dropdown = host("dropdown");
FormBase.Dropdown.Item = host("dropdown-item");
export const Form = FormBase;

const PanelBase = host("panel") as any;
PanelBase.Section = host("panel-section");
export const ActionPanel = PanelBase;

const ActionBase = host("action") as any;
ActionBase.SubmitForm = host("action");
export const Action = ActionBase;

export const Icon = new Proxy({}, { get: (_t, name) => String(name) }) as Record<string, string>;
export const Keyboard = { Shortcut: { Common: { Open: "open", Refresh: "refresh", New: "new", Edit: "edit", Remove: "remove" } } };
export const Toast = { Style: { Animated: "animated-style", Success: "success-style", Failure: "failure-style" } };

export const Alert = { ActionStyle: { Destructive: "destructive" } };
export const confirmAlert = vi.fn(async () => true);
export const Clipboard = { copy: vi.fn(async () => {}) };
export const open = vi.fn(async () => {});
export const closeMainWindow = vi.fn(async () => {});
export const showHUD = vi.fn(async () => {});
export const showToast = vi.fn(async (options: Record<string, unknown>) => ({ ...options }));
export const openExtensionPreferences = vi.fn(async () => {});
export const getPreferenceValues = vi.fn((): { bwPath?: string } => ({}));
