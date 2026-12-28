import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsImport, StatsImportProblem, StatsImportSource } from '../../../../shared/stats.ts';
import { type ImportStep, importStep } from '../../api/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { useStatsImport } from '../../hooks/useStatsImport.ts';

type Job<S extends StatsImport['state']> = Extract<StatsImport, { state: S }>;
type Run = (step: ImportStep) => void;

/** Names, the same in every language. */
const SOURCES: Record<StatsImportSource, string> = { lastfm: 'Last.fm', navidrome: 'Navidrome' };

const PROBLEMS: Record<StatsImportProblem, (source: StatsImportSource) => string> = {
  no_player: (source) => `stats.import.noPlayer.${source}`,
  sign_in: (source) => `stats.import.signIn.${source}`,
  source_down: () => 'stats.import.sourceDown',
};

function Problem({ source, problem }: { source: StatsImportSource; problem: StatsImportProblem | undefined }) {
  const { t } = useTranslation();
  if (!problem) return null;

  return (
    <p className="msg" role="alert">
      {t(PROBLEMS[problem](source), { source: SOURCES[source] })}
    </p>
  );
}

function Account({ user, device }: { user?: string; device?: string }) {
  const { t } = useTranslation();
  return <p className="sub">{t('stats.import.account', { user, device })}</p>;
}

interface CheckingProps {
  source: StatsImportSource;
  job: Job<'checking'>;
  cancel: ReactNode;
  resume: ReactNode;
}

function Checking({ source, job, cancel, resume }: CheckingProps) {
  const { t } = useTranslation();
  const f = useFormats();
  const { running, user, received, total } = job;
  if (running && !user) return <p className="sub">{t('stats.import.searching')}</p>;

  return (
    <>
      <Account user={user} device={job.device} />
      <progress className="stats-progress" aria-label={SOURCES[source]} value={received} max={total || undefined} />
      <p className="sub" role="status">
        {total
          ? t('stats.import.progress', { received: f.number(received), total: f.number(total) })
          : t('stats.import.received', { received: f.number(received) })}
      </p>
      {running ? (
        <p className="sub">{t('stats.import.keepOpen')}</p>
      ) : (
        <p className="sub">{t('stats.import.stopped')}</p>
      )}
      <Problem source={source} problem={job.problem} />
      <div className="confirm-actions gap-top">
        {!running && resume}
        {cancel}
      </div>
    </>
  );
}

function Found({ job, busy, run, cancel }: { job: Job<'ready'>; busy: boolean; run: Run; cancel: ReactNode }) {
  const { t } = useTranslation();
  const f = useFormats();
  const fresh = job.found - job.known;
  const numbers = [
    ['stats.import.found', job.found],
    ['stats.import.known', job.known],
    ['stats.import.fresh', fresh],
    ...(job.rejected ? [['stats.import.rejected', job.rejected] as const] : []),
  ] as const;

  return (
    <>
      <Account user={job.user} device={job.device} />
      <dl className="stats-tiles stats-import-found">
        {numbers.map(([label, value]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{f.number(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="confirm-actions gap-top">
        {fresh > 0 && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('apply')}>
            {t('stats.import.take', { value: f.number(fresh) })}
          </button>
        )}
        {cancel}
      </div>
    </>
  );
}

function Done({ source, job, busy, run }: { source: StatsImportSource; job: Job<'done'>; busy: boolean; run: Run }) {
  const { t } = useTranslation();
  const f = useFormats();
  const [asking, setAsking] = useState(false);

  return (
    <>
      <p className="sub">{t('stats.import.done', { value: f.number(job.taken), month: f.monthYear(job.oldestDay) })}</p>
      {asking ? (
        <div className="confirm gap-top" role="alertdialog" aria-labelledby={`stats-import-remove-${source}`}>
          <p id={`stats-import-remove-${source}`}>{t('stats.import.removeConfirm', { source: SOURCES[source] })}</p>
          <div className="confirm-actions">
            <button type="button" className="btn danger" disabled={busy} onClick={() => run('remove')}>
              {t('stats.import.removeYes')}
            </button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setAsking(false)}>
              {t('connect.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="confirm-actions">
          <button type="button" className="btn ghost" onClick={() => setAsking(true)}>
            {t('stats.import.remove')}
          </button>
        </div>
      )}
    </>
  );
}

interface SourceProps {
  source: StatsImportSource;
  job: StatsImport;
  reload: () => void;
  onChanged: () => void;
}

/** One history: check it, see what was found, then say yes. Can be taken back. */
function Source({ source, job, reload, onChanged }: SourceProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (job.state === 'idle' && !job.available && !job.problem) return null;

  const run = async (step: ImportStep) => {
    setBusy(true);
    const ok = await importStep(source, step);
    setBusy(false);
    setFailed(!ok);
    reload();
    if (ok && (step === 'apply' || step === 'remove')) onChanged();
  };

  const button = (step: ImportStep, label: string, look = 'btn') => (
    <button type="button" className={look} disabled={busy} onClick={() => void run(step)}>
      {t(label, { source: SOURCES[source] })}
    </button>
  );
  const cancel = button('cancel', 'connect.cancel', 'btn ghost');
  const start = (step: ImportStep) => void run(step);

  return (
    <section className="stats-import-source" aria-labelledby={`stats-import-${source}`}>
      <h3 id={`stats-import-${source}`}>{SOURCES[source]}</h3>
      {job.state === 'idle' && (
        <>
          <div className="confirm-actions">{button('start', 'stats.import.check')}</div>
          <Problem source={source} problem={job.problem} />
        </>
      )}
      {job.state === 'checking' && (
        <Checking source={source} job={job} cancel={cancel} resume={button('start', 'stats.import.continue')} />
      )}
      {job.state === 'ready' && <Found job={job} busy={busy} run={start} cancel={cancel} />}
      {job.state === 'done' && <Done source={source} job={job} busy={busy} run={start} />}
      {failed && (
        <p className="msg" role="alert">
          {t('stats.data.failed')}
        </p>
      )}
    </section>
  );
}

/** Takes over a listening history from Last.fm or Navidrome once. */
export function StatsImportCard({ onChanged }: { onChanged: () => void }) {
  const { t } = useTranslation();
  const { jobs, reload } = useStatsImport();
  if (!jobs) return null;

  return (
    <section id="statsImportCard" className="card" aria-labelledby="stats-import-title">
      <h2 id="stats-import-title">{t('stats.import.title')}</h2>
      <p className="sub">{t('stats.import.intro')}</p>
      {(Object.keys(SOURCES) as StatsImportSource[]).map((source) => (
        <Source key={source} source={source} job={jobs[source]} reload={reload} onChanged={onChanged} />
      ))}
    </section>
  );
}
