import { Action, ActionPanel, Form } from "@vicinae/api";
import { useState } from "react";

interface Props {
  submitTitle: string;
  busy: boolean;
  error?: string;
  onSubmit: (password: string) => void;
}

/** The typed password lives only in this field and is cleared on submit. */
export function PasswordForm({ submitTitle, busy, error, onSubmit }: Props) {
  const [value, setValue] = useState("");
  return (
    <Form
      isLoading={busy}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={submitTitle}
            onSubmit={(values) => {
              setValue("");
              onSubmit(String(values.password ?? ""));
            }}
          />
        </ActionPanel>
      }
    >
      <Form.PasswordField id="password" title="Master Password" value={value} onChange={setValue} error={error} autoFocus />
    </Form>
  );
}
