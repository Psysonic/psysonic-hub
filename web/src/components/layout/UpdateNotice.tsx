import { CircleArrowUp, ExternalLink } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useHubStore } from '../../store/useHubStore.ts';
import { CopyCommand } from '../common/CopyCommand.tsx';

/** How a hub started with Docker Compose updates (a command, not translated). */
export const UPDATE_COMMAND = 'docker compose pull && docker compose up -d';

/**
 * A newer hub version: a button beside the connection status that opens a small window with the release notes
 * and how to update. It cannot be dismissed: the hub and the apps work best on the same version.
 */
export function UpdateNotice() {
  const { t } = useTranslation();
  const update = useHubStore((s) => s.update);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const titleId = useId();

  // A click or tap anywhere else closes the window.
  useEffect(() => {
    if (!open) return;

    const outside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };

    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  if (!update) return null;

  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !open) return;
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div className="update" onKeyDown={closeOnEscape}>
      <button
        ref={button}
        type="button"
        className="update-pill"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        <CircleArrowUp aria-hidden="true" />
        {t('update.button', { version: update.version })}
      </button>
      {open && (
        <div ref={panel} id={panelId} className="update-panel" role="region" aria-labelledby={titleId}>
          <div>
            <p id={titleId} className="update-title">
              {t('update.title', { version: update.version })}
            </p>
            <p className="sub">{t('update.current', { current: update.current })}</p>
          </div>
          <a className="update-notes" href={update.url} target="_blank" rel="noopener noreferrer">
            {t('update.whatsNew')}
            <ExternalLink aria-hidden="true" />
          </a>
          <CopyCommand label={t('update.howTo')} command={UPDATE_COMMAND} />
          <p className="update-hint">{t('update.folderHint')}</p>
        </div>
      )}
    </div>
  );
}
