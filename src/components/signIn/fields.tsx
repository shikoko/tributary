import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import type { SignIn } from "./SignInDialog";

/** "https://GitLab.example.com/" → "gitlab.example.com" (the server checks it properly). */
export const cleanHost = (text: string) =>
  text
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "email";
  /** A token: hidden as it's typed, and never filled in by the browser. */
  secret?: boolean;
  autoFocus?: boolean;
  disabled: boolean;
}

/** A field of a sign-in: a server, an email or a token, typed as it is (no corrections). */
export function TextField({ label, value, onChange, placeholder, type, secret = false, autoFocus, disabled }: TextFieldProps) {
  return (
    <Field label={label}>
      <input
        className="text-input"
        type={secret ? "password" : type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete={secret ? "off" : undefined}
        autoFocus={autoFocus}
        disabled={disabled}
      />
    </Field>
  );
}

interface BrowserProps {
  signIn: SignIn;
  label: string;
  /** Said while the browser is open. */
  waiting: string;
  /** Beside the button: what signs in there. */
  hint: string;
  /** It can't sign in yet (no server typed). */
  disabled?: boolean;
  onClick: () => void;
}

/** Signing in in the browser, with Git Credential Manager. */
export function BrowserSignIn({ signIn, label, waiting, hint, disabled = false, onClick }: BrowserProps) {
  return (
    <div className="sign-in-browser">
      <Button type="button" kind="outline" onClick={onClick} disabled={signIn.busy || disabled}>
        <span className="button-label">{signIn.running === "browser" ? waiting : label}</span>
      </Button>
      <span className="hint">{hint}</span>
    </div>
  );
}
