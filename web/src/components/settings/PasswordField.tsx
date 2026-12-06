import { Eye, EyeOff } from 'lucide-react';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: 'current-password' | 'new-password';
  /** Shown as text instead of dots. */
  shown: boolean;
  onToggle: () => void;
  describedBy?: string;
  invalid?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

/** A password input with a show/hide button. */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  shown,
  onToggle,
  describedBy,
  invalid,
  inputRef,
}: Props) {
  const { t } = useTranslation();

  return (
    <div className="pw-field">
      <label className="field" htmlFor={id}>
        {label}
      </label>
      <div className="copy-row">
        <input
          ref={inputRef}
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn small"
          aria-label={shown ? t('password.hide') : t('password.show')}
          aria-controls={id}
          onClick={onToggle}
        >
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
