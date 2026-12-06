import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ratePassword, userNameOk } from '../../../../shared/passwordRules.ts';
import { savePassword } from '../../api/webPassword.ts';
import type { Notice } from '../../types.ts';
import { passwordNotice } from '../../utils/passwordNotice.ts';
import { NewPasswordField } from './NewPasswordField.tsx';

/** No password yet (the page signed in with the device token): set a user name and the first password. */
export function FirstPasswordForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [user, setUser] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Notice | null>(null);
  const ready = userNameOk(user) && !ratePassword(next).problem;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const r = await savePassword({ user: user.trim(), next });
    setBusy(false);
    if ('error' in r) return setError(passwordNotice(r));
    onDone();
  };

  return (
    <form className="pw-form" onSubmit={(e) => void submit(e)}>
      <p className="sub">{t('password.firstIntro')}</p>
      <div className="pw-field">
        <label className="field" htmlFor="pwUser">
          {t('login.username')}
        </label>
        <input
          id="pwUser"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={user}
          aria-invalid={error?.key === 'password.error.badUser' || undefined}
          onChange={(e) => {
            setUser(e.target.value);
            setError(null);
          }}
        />
      </div>
      <NewPasswordField
        id="pwFirst"
        value={next}
        onChange={(v) => {
          setNext(v);
          setError(null);
        }}
      />
      <button type="submit" className="btn block" disabled={busy || !ready}>
        {t('password.setFirst')}
      </button>
      <div className="msg" role="alert">
        {error && t(error.key, error.values ?? {})}
      </div>
    </form>
  );
}
