import { Check, Copy } from 'lucide-react';
import { type RefObject, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { copyText } from '../../utils/copyText.ts';

interface Props {
  value: string;
  /** Where the value is shown: selected and copied the old way over plain http. */
  field: RefObject<HTMLElement | null>;
}

/** Copies `value` and says "Copied" for a moment. */
export function CopyButton({ value, field }: Props) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!(await copyText(value, field.current))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button type="button" className="btn ghost icon-label" onClick={() => void copy()}>
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? t('connect.copied') : t('connect.copy')}
    </button>
  );
}
