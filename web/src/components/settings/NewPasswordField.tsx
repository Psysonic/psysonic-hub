import { Check, Copy, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ratePassword } from '../../../../shared/passwordRules.ts';
import { copyText } from '../../utils/copyText.ts';
import { suggestPassword } from '../../utils/suggestPassword.ts';
import { PasswordField } from './PasswordField.tsx';
import { StrengthMeter } from './StrengthMeter.tsx';

/**
 * The new password: typed, or suggested by the page (then shown, with Copy). Below it the strength
 * meter and one line that says what is still wrong, or what to do next.
 */
export function NewPasswordField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const [suggested, setSuggested] = useState(false);
  const [copied, setCopied] = useState(false);
  const rating = ratePassword(value);
  const problem = value ? rating.problem : null;

  const suggest = () => {
    onChange(suggestPassword());
    setShown(true);
    setSuggested(true);
    setCopied(false);
  };

  const copy = async () => {
    if (!(await copyText(value, input.current))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const hint = problem ? t(`password.problem.${problem}`) : suggested ? t('password.suggestHint') : t('password.hint');

  return (
    <>
      <PasswordField
        id={id}
        label={t('password.new')}
        value={value}
        onChange={(v) => {
          onChange(v);
          setSuggested(false);
        }}
        autoComplete="new-password"
        shown={shown}
        onToggle={() => setShown(!shown)}
        describedBy={`${id}-meter ${id}-hint`}
        invalid={!!problem}
        inputRef={input}
      />
      <div className="pw-tools">
        <button type="button" className="btn ghost small icon-label" onClick={suggest}>
          <Sparkles aria-hidden="true" />
          {suggested ? t('password.suggestAgain') : t('password.suggest')}
        </button>
        {suggested && (
          <button type="button" className="btn ghost small icon-label" onClick={() => void copy()}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied ? t('connect.copied') : t('connect.copy')}
          </button>
        )}
      </div>
      <StrengthMeter id={`${id}-meter`} strength={rating.strength} />
      <p id={`${id}-hint`} className={problem ? 'pw-hint bad' : 'pw-hint'} aria-live="polite">
        {hint}
      </p>
    </>
  );
}
