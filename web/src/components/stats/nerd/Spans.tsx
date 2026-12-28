export interface Span {
  name: string;
  /** Days, YYYY-MM-DD. */
  from: string;
  to: string;
  value: string;
}

/** One line per span on a shared axis of time. */
export function Spans({ spans }: { spans: Span[] }) {
  const start = Math.min(...spans.map((s) => Date.parse(s.from)));
  const length = Math.max(1, Math.max(...spans.map((s) => Date.parse(s.to))) - start);
  const at = (day: string) => ((Date.parse(day) - start) / length) * 100;

  return (
    <ol className="stats-spans">
      {spans.map((s, i) => (
        <li key={i}>
          <b title={s.name}>{s.name}</b>
          <span>{s.value}</span>
          <div aria-hidden="true">
            <i style={{ left: `${at(s.from)}%`, right: `${100 - at(s.to)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}
