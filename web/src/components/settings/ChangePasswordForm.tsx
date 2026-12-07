import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ratePassword } from '../../../../shared/passwordRules.ts';
import { savePassword } from '../../api/webPassword.ts';
import type { Notice } from '../../types.ts';
import { passwordNotice } from '../../utils/passwordNotice.ts';
import { NewPasswordField } from './NewPasswordField.tsx';
import { PasswordField } from './PasswordField.tsx';

/** Change the password: the current one, then the new one. `onDone` gets how many other browsers were signed out. */
export function ChangePasswordForm({
  user,
  onDone,
  onCancel,
}: {
  user: string;
  onDone: (signedOut: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Notice | null>(null);
  const ready = !!current && !ratePassword(next).problem;
  const currentRef = useRef<HTMLInputElement>(null);

  // Opening the form puts the cursor in its first field (keyboard and screen reader users start there).
  useEffect(() => currentRef.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const r = await savePassword({ current, next });
    setBusy(false);
    if ('error' in r) return setError(passwordNotice(r));
    onDone(r.signedOut);
  };

  return (
    <form className="pw-form" onSubmit={(e) => void submit(e)}>
      {/* Lets password managers know whose password changes. */}
      <input
        className="sr-only"
        type="text"
        autoComplete="username"
        value={user}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
      />
      <PasswordField
        id="pwCurrent"
        label={t('password.current')}
        value={current}
        onChange={(v) => {
          setCurrent(v);
          setError(null);
        }}
        autoComplete="current-password"
        shown={showCurrent}
        onToggle={() => setShowCurrent(!showCurrent)}
        invalid={error?.key === 'password.error.wrong'}
        describedBy={error ? 'pw-error' : undefined}
        inputRef={currentRef}
      />
      <NewPasswordField
        id="pwNew"
        value={next}
        onChange={(v) => {
          setNext(v);
          setError(null);
        }}
      />
      <p className="pw-hint">{t('password.signsOutOthers')}</p>
      <div className="confirm-actions gap-top">
        <button type="submit" className="btn" disabled={busy || !ready}>
          {t('password.change')}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
          {t('connect.cancel')}
        </button>
      </div>
      <div id="pw-error" className="msg" role="alert">
        {error && t(error.key, error.values ?? {})}
      </div>
    </form>
  );
}
