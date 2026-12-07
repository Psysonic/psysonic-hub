import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { PasswordInfo } from '../../types.ts';
import { ChangePasswordForm } from './ChangePasswordForm.tsx';

/** Who signs in and where the password comes from. */
function PasswordFacts({ info }: { info: PasswordInfo }) {
  const { t, i18n } = useTranslation();
  const source =
    info.source === 'stored' && info.changedAt
      ? t('password.changedOn', { date: new Date(info.changedAt).toLocaleDateString(i18n.language) })
      : t('password.fromEnv');

  return (
    <dl className="pw-facts">
      <dt>{t('login.username')}</dt>
      <dd>{info.user}</dd>
      <dt>{t('login.password')}</dt>
      <dd>{source}</dd>
    </dl>
  );
}

/**
 * With a password: a warning when it is easy to guess, who signs in, and "Change password", which
 * opens the form in place. Without a data dir the password can only be changed on the server.
 */
export function PasswordDetails({
  info,
  onOpen,
  onChanged,
}: {
  info: PasswordInfo;
  onOpen: () => void;
  onChanged: (signedOut: number) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const changeRef = useRef<HTMLButtonElement>(null);
  const backToButton = useRef(false);

  // Cancel puts the focus back on the button that opened the form.
  useEffect(() => {
    if (!open && backToButton.current) changeRef.current?.focus();
    backToButton.current = false;
  }, [open]);

  const cancel = () => {
    backToButton.current = true;
    setOpen(false);
  };

  return (
    <>
      {info.weak && !open && (
        <p className="pw-warn">
          <TriangleAlert aria-hidden="true" />
          {t('password.weak')}
        </p>
      )}
      <PasswordFacts info={info} />
      {open && (
        <ChangePasswordForm
          user={info.user}
          onCancel={cancel}
          onDone={(signedOut) => {
            setOpen(false);
            onChanged(signedOut);
          }}
        />
      )}
      {!open && info.canStore && (
        <button
          ref={changeRef}
          type="button"
          className={info.weak ? 'btn gap-top' : 'btn ghost gap-top'}
          onClick={() => {
            onOpen();
            setOpen(true);
          }}
        >
          {t('password.change')}
        </button>
      )}
      {!info.canStore && <p className="sub gap-top">{t('password.noDataDir')}</p>}
    </>
  );
}
