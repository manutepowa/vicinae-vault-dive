import { Action, ActionPanel, Form, useNavigation } from "@vicinae/api";
import { useEffect, useRef, useState } from "react";
import { EMPTY_VALUES, type LoginFormValues } from "../lib/login-form";
import type { Session } from "../lib/session";
import { useCloseOnSessionEnd, useMounted, useSession } from "./use-session";

const KEEP = "Leave blank to keep the current one";

/** Creates a login, or edits the one with `id`. Holds only what its fields show. */
export function LoginForm({ session, id }: { session: Session; id?: string }) {
  const { folders } = useSession(session);
  const { pop } = useNavigation();
  const mounted = useMounted();
  useCloseOnSessionEnd(session);
  const [opened, setOpened] = useState(id === undefined ? EMPTY_VALUES : null);
  const [values, setValues] = useState(EMPTY_VALUES);
  const [nameError, setNameError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  useEffect(() => {
    if (id === undefined) return;
    const { epoch } = session.snapshot();
    void session.editValues(id).then((loaded) => {
      if (!mounted.current) return;
      if (loaded) {
        setOpened(loaded);
        setValues(loaded);
      } else if (session.snapshot().epoch === epoch) {
        pop();
      }
    });
  }, []);

  if (!opened) return <Form isLoading />;

  const field = (key: keyof LoginFormValues) => ({
    id: key,
    value: values[key],
    onChange: (value: string) => {
      setValues((previous) => ({ ...previous, [key]: value }));
      if (key === "name") setNameError(undefined);
    },
  });

  const submit = async (submitted: LoginFormValues) => {
    if (running.current) return;
    if (!submitted.name.trim()) {
      setNameError("Name is required");
      return;
    }
    running.current = true;
    setBusy(true);
    const close = await session.save(id ?? null, opened, submitted);
    running.current = false;
    if (!mounted.current) return;
    setBusy(false);
    if (close) pop();
  };

  const secretPlaceholder = id === undefined ? undefined : KEEP;

  return (
    <Form
      isLoading={busy}
      navigationTitle={id === undefined ? "New Login" : "Edit Login"}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Login" onSubmit={(input) => submit({ ...values, ...input } as LoginFormValues)} />
        </ActionPanel>
      }
    >
      <Form.TextField title="Name" {...field("name")} error={nameError} autoFocus />
      <Form.TextField title="Username" {...field("username")} />
      <Form.PasswordField title="Password" {...field("password")} placeholder={secretPlaceholder} />
      <Form.PasswordField title="Authenticator Key (TOTP)" {...field("totp")} placeholder={secretPlaceholder} />
      <Form.TextArea title="Websites" {...field("websites")} placeholder="One per line" />
      <Form.Dropdown title="Folder" {...field("folderId")}>
        {folders.map((folder) => (
          <Form.Dropdown.Item key={folder.id ?? ""} title={folder.name} value={folder.id ?? ""} />
        ))}
      </Form.Dropdown>
      <Form.TextArea title="Notes" {...field("notes")} />
    </Form>
  );
}
