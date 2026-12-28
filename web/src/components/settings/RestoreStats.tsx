import { type ChangeEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsBackupInfo } from '../../../../shared/stats.ts';
import { dayDate, useFormats } from '../../hooks/useFormats.ts';

const FROM_FILE = 'file';

/** Picks one of the hub's backups or a downloaded file, and says what restoring replaces. */
export function RestoreStats({
  backups,
  busy,
  onRestore,
  onCancel,
}: {
  backups: StatsBackupInfo[];
  busy: boolean;
  onRestore: (from: string | File) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormats();
  const [source, setSource] = useState(backups[0]?.name ?? FROM_FILE);
  const [file, setFile] = useState<File>();
  const from = source === FROM_FILE ? file : source;
  const pickFile = (e: ChangeEvent<HTMLInputElement>) => setFile(e.target.files?.[0]);
  const dayOf = (b: StatsBackupInfo) => b.name.slice('stats-'.length, -'.db'.length);

  return (
    <div className="confirm gap-top" role="group" aria-label={t('stats.data.restore')}>
      <p>{t('stats.data.restoreConfirm')}</p>
      <select aria-label={t('stats.data.whichBackup')} value={source} onChange={(e) => setSource(e.target.value)}>
        {backups
          .filter((b) => !Number.isNaN(dayDate(dayOf(b)).getTime()))
          .map((b) => (
            <option key={b.name} value={b.name}>
              {f.day(dayOf(b))}
            </option>
          ))}
        <option value={FROM_FILE}>{t('stats.data.fromFile')}</option>
      </select>
      {source === FROM_FILE && (
        <input type="file" accept=".db" aria-label={t('stats.data.fromFile')} onChange={pickFile} />
      )}
      <div className="confirm-actions">
        <button type="button" className="btn danger" disabled={busy || !from} onClick={() => from && onRestore(from)}>
          {t('stats.data.restore')}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
          {t('connect.cancel')}
        </button>
      </div>
    </div>
  );
}
