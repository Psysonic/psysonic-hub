import { BarRow } from '../BarRow.tsx';

export interface RankingRow {
  name: string;
  detail?: string;
  /** What the bar shows. */
  amount: number;
  /** What the line says. */
  value: string;
}

/** Lines with bars relative to the longest one. */
export function Ranking({ rows, places = true }: { rows: RankingRow[]; places?: boolean }) {
  const max = Math.max(...rows.map((r) => r.amount));

  return (
    <ol className="stats-list">
      {rows.map((r, i) => (
        <BarRow
          key={i}
          place={places ? i + 1 : undefined}
          name={r.name}
          detail={r.detail}
          value={r.value}
          share={r.amount / max}
        />
      ))}
    </ol>
  );
}
