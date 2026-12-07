import { useTranslation } from 'react-i18next';

import type { PasswordStrength } from '../../../../shared/passwordRules.ts';

/** How strong the typed password looks: filled bars plus a word, so it never relies on colour alone. */
export function StrengthMeter({ id, strength }: { id: string; strength: PasswordStrength }) {
  const { t } = useTranslation();

  return (
    <div id={id} className={`pw-meter s${strength}`}>
      <span className="pw-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {strength > 0 && (
        <span className="pw-level">
          <span className="sr-only">{t('password.strength')} </span>
          {t(`password.strength.${strength}`)}
        </span>
      )}
    </div>
  );
}
