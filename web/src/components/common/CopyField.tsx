import { type ReactNode, useRef } from 'react';

import { CopyButton } from './CopyButton.tsx';

interface Props {
  id: string;
  label: string;
  value: string;
  /** Shown as dots until revealed (the text is still what gets copied). */
  secret?: boolean;
  /** Extra buttons next to Copy. */
  children?: ReactNode;
}

/** A read-only value with a Copy button. */
export function CopyField({ id, label, value, secret, children }: Props) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="copy-field">
      <label className="field" htmlFor={id}>
        {label}
      </label>
      <div className="copy-row">
        <input ref={input} id={id} type={secret ? 'password' : 'text'} readOnly value={value} spellCheck={false} />
        {children}
        <CopyButton value={value} field={input} />
      </div>
    </div>
  );
}
