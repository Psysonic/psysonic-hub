import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { deleteStats, downloadBackup, restoreBackup } from '../../api/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { useStatsStatus } from '../../hooks/useStatsStatus.ts';
import type { Notice } from '../../types.ts';
import { RestoreStats } from './RestoreStats.tsx';

function DeleteStats({ busy, onDelete, onCancel }: { busy: boolean; onDelete: () => void; onCancel: () => void }) {
  const { t } = useTranslation();

  return (
    <div className="confirm gap-top" role="alertdialog" aria-labelledby="stats-delete-text">
      <p id="stats-delete-text">{t('stats.data.deleteConfirm')}</p>
      <div className="confirm-actions">
        <button type="button" className="btn danger" disabled={busy} onClick={onDelete}>
          {t('stats.data.deleteYes')}
        </button>
        <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
          {t('connect.cancel')}
        </button>
      </div>
    </div>
  );
}

type Panel = 'restore' | 'delete';
type Outcome = Notice & { failed?: boolean };

function DataButtons({
  empty,
  busy,
  onDownload,
  onOpen,
}: {
  empty: boolean;
  busy: boolean;
  onDownload: () => void;
  onOpen: (panel: Panel) => void;
}) {
  const { t } = useTranslation();
  const button = (label: string, onClick: () => void) => (
    <button type="button" className="btn ghost" disabled={busy} onClick={onClick}>
      {t(label)}
    </button>
  );

  return (
    <div className="confirm-actions">
      {!empty && button('stats.data.download', onDownload)}
      {button('stats.data.restore', () => onOpen('restore'))}
      {!empty && button('stats.data.delete', () => onOpen('delete'))}
    </div>
  );
}

function NoticeLine({ notice }: { notice: Outcome }) {
  const { t } = useTranslation();

  return (
    <p className={notice.failed ? 'msg' : 'sub'} role={notice.failed ? 'alert' : 'status'}>
      {t(notice.key, notice.values ?? {})}
    </p>
  );
}

function useBackupLine(madeAt: string | undefined): string {
  const { t, i18n } = useTranslation();
  const f = useFormats();
  if (!madeAt) return t('stats.data.noBackup');
  const made = new Date(madeAt);
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(made);
  const today = made.toDateString() === new Date().toDateString();
  return today
    ? t('stats.data.backupToday', { time })
    : t('stats.data.backupOn', { day: f.day(made.toISOString().slice(0, 10)), time });
}

/** The stored listening data on the Settings page: download, restore and delete. */
export function StatsDataCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useTranslation();
  const f = useFormats();
  const { status, reload } = useStatsStatus();
  const [open, setOpen] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Outcome | null>(null);
  const backupLine = useBackupLine(status?.available ? status.backups[0]?.madeAt : undefined);

  if (!status?.available) return null;

  /** `work` says what came of it; null = done, and nothing in the hub has changed. */
  const run = async (work: () => Promise<Outcome | null>) => {
    setBusy(true);
    setNotice(null);
    const outcome = await work();
    setBusy(false);
    setNotice(outcome);
    if (outcome?.failed) return;
    setOpen(null);
    if (!outcome) return;
    void reload();
    onChanged();
  };

  const failed: Outcome = { key: 'stats.data.failed', failed: true };

  const restore = async (from: string | File): Promise<Outcome> => {
    const answer = await restoreBackup(from);

    if ('error' in answer) {
      const newer = answer.error === 'newer_backup';
      return { key: newer ? 'stats.data.restoreNewer' : 'stats.data.restoreFailed', failed: true };
    }

    if (!answer.rejected) return { key: 'stats.data.restored' };
    return { key: 'stats.data.restoredPartly', values: { value: f.number(answer.rejected) } };
  };

  const show = (what: Panel | null) => {
    setNotice(null);
    setOpen(what);
  };

  return (
    <section id="statsDataCard" className="card" aria-labelledby="stats-data-title">
      <h2 id="stats-data-title">{t('stats.data.title')}</h2>
      <p className="sub">{backupLine}</p>
      {!open && (
        <DataButtons
          empty={!status.plays}
          busy={busy}
          onDownload={() => void run(async () => ((await downloadBackup()) ? null : failed))}
          onOpen={show}
        />
      )}
      {open === 'restore' && (
        <RestoreStats
          backups={status.backups}
          busy={busy}
          onRestore={(from) => void run(() => restore(from))}
          onCancel={() => show(null)}
        />
      )}
      {open === 'delete' && (
        <DeleteStats
          busy={busy}
          onDelete={() => void run(async () => ((await deleteStats()) ? { key: 'stats.data.deleted' } : failed))}
          onCancel={() => show(null)}
        />
      )}
      {notice && <NoticeLine notice={notice} />}
    </section>
  );
}
