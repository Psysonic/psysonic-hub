import { CircleCheck } from 'lucide-react';
import { type Ref, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { usePasswordInfo } from '../../hooks/usePasswordInfo.ts';
import { useHubStore } from '../../store/useHubStore.ts';
import type { Notice } from '../../types.ts';
import { FirstPasswordForm } from './FirstPasswordForm.tsx';
import { PasswordDetails } from './PasswordDetails.tsx';

/** Says what just changed; it takes the focus, so screen readers read it out. */
function DoneLine({ notice, ref }: { notice: Notice; ref: Ref<HTMLParagraphElement> }) {
  const { t } = useTranslation();

  return (
    <p className="pw-done" role="status" tabIndex={-1} ref={ref}>
      <CircleCheck aria-hidden="true" />
      {t(notice.key, notice.values ?? {})}
    </p>
  );
}

/**
 * The web login on the Settings page: with a password, who signs in and "Change password";
 * without one (the page signed in with the device token), setting the first one.
 */
export function PasswordCard() {
  const { t } = useTranslation();
  const { info, failed, reload } = usePasswordInfo();
  const [done, setDone] = useState<Notice | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);

  // After a change the focus goes to the message that says so (keyboard and screen reader users).
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (!info && !failed) return null;

  const finished = (notice: Notice) => {
    setDone(notice);
    void reload();
  };

  const firstSet = () => {
    useHubStore.setState({ mode: 'password' }); // the hub now asks for the password; this page got a session
    finished({ key: 'password.firstDone' });
  };

  return (
    <section id="passwordCard" className="card" aria-labelledby="pw-title">
      <h2 id="pw-title">{t('password.title')}</h2>
      {done && <DoneLine notice={done} ref={doneRef} />}
      {info?.mode === 'token' && <FirstPasswordForm onDone={firstSet} />}
      {info?.mode === 'password' && (
        <PasswordDetails
          info={info}
          onOpen={() => setDone(null)}
          onChanged={(signedOut) => finished({ key: 'password.done', values: { count: signedOut } })}
        />
      )}
      {failed && !info && (
        <div className="msg" role="alert">
          {t('password.error.failed')}
        </div>
      )}
    </section>
  );
}
