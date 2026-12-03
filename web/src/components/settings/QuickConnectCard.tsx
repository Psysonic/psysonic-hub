import { CircleCheck } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { codeDigits, quickConnect } from '../../api/quickConnect.ts';

type Step = { at: 'enter' } | { at: 'confirm'; code: string; name: string } | { at: 'done'; name: string };

/** Sign in a TV: type the code it shows, check which device it is, confirm. */
export function QuickConnectCard() {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ at: 'enter' });
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const focusRef = useRef<HTMLElement | null>(null);

  // Each new step moves the focus to its first thing to read or do (keyboard and screen reader users);
  // opening the page does not.
  const moved = useRef(false);

  useEffect(() => {
    if (moved.current) focusRef.current?.focus();
    moved.current = true;
  }, [step.at]);

  const errorText = (e: string) =>
    t(e === 'invalid_code' ? 'qc.invalid' : e === 'too_many_failed_attempts' ? 'qc.tooMany' : 'qc.failed');

  const check = async (e: FormEvent) => {
    e.preventDefault();
    const code = codeDigits(typed);
    if (!code) return setError(t('qc.invalid'));
    setBusy(true);
    const r = await quickConnect('check', code);
    setBusy(false);
    if ('error' in r) return setError(errorText(r.error));
    setError('');
    setStep({ at: 'confirm', code, name: r.name });
  };

  const approve = async (code: string) => {
    setBusy(true);
    const r = await quickConnect('approve', code);
    setBusy(false);

    if ('error' in r) {
      setError(errorText(r.error));
      setStep({ at: 'enter' });
      return;
    }

    setTyped('');
    setStep({ at: 'done', name: r.name });
  };

  const restart = () => {
    setTyped('');
    setError('');
    setStep({ at: 'enter' });
  };

  return (
    <section id="quickConnectCard" className="card" aria-labelledby="qc-title">
      <h2 id="qc-title">{t('qc.title')}</h2>

      {step.at === 'enter' && (
        <form className="qc-form" onSubmit={(e) => void check(e)}>
          <p className="sub">{t('qc.intro')}</p>
          <label htmlFor="qcCode" className="qc-label">
            {t('qc.code')}
          </label>
          <input
            id="qcCode"
            type="text"
            ref={(el) => void (focusRef.current = el)}
            className="qc-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={12}
            value={typed}
            aria-invalid={!!error}
            aria-describedby={error ? 'qc-error' : undefined}
            onChange={(e) => {
              setTyped(e.target.value);
              setError('');
            }}
          />
          <button type="submit" className="btn" disabled={busy || !codeDigits(typed)}>
            {t('qc.continue')}
          </button>
        </form>
      )}

      {step.at === 'confirm' && (
        <div className="qc-form">
          <p className="qc-question" tabIndex={-1} ref={(el) => void (focusRef.current = el)}>
            {t('qc.confirm', { name: step.name })}
          </p>
          <p className="sub">{t('qc.warning')}</p>
          <div className="confirm-actions">
            <button type="button" className="btn" disabled={busy} onClick={() => void approve(step.code)}>
              {t('qc.connect')}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={restart}>
              {t('connect.cancel')}
            </button>
          </div>
        </div>
      )}

      {step.at === 'done' && (
        <div className="qc-form">
          <p className="qc-done" role="status" tabIndex={-1} ref={(el) => void (focusRef.current = el)}>
            <CircleCheck aria-hidden="true" />
            {t('qc.done', { name: step.name })}
          </p>
          <button type="button" className="btn ghost" onClick={restart}>
            {t('qc.another')}
          </button>
        </div>
      )}

      <div id="qc-error" className="msg" role="alert">
        {error}
      </div>
    </section>
  );
}
