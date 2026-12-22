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
  // Vicinae refuses to submit while a field shows an error, so typing has to clear it.
  const [edited, setEdited] = useState(false);
  return (
    <Form
      isLoading={busy}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={submitTitle}
            onSubmit={(values) => {
              setValue("");
              setEdited(false);
              onSubmit(String(values.password ?? ""));
            }}
          />
        </ActionPanel>
      }
    >
      <Form.PasswordField
        id="password"
        title="Master Password"
        value={value}
        onChange={(next) => {
          setValue(next);
          setEdited(true);
        }}
        error={edited ? undefined : error}
        autoFocus
      />
    </Form>
  );
}
