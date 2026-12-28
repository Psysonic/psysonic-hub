export interface Column {
  label: string;
  amount: number;
  /** Written above the column; without one, it is the tooltip only. */
  value: string;
  /** A second, paler column to the left to compare with. */
  before?: { amount: number; value: string };
}

const ROOM_FOR_VALUES = 0.88;

/** Upright bars over their labels. */
export function Columns({ columns }: { columns: Column[] }) {
  const max = Math.max(1, ...columns.flatMap((c) => [c.amount, c.before?.amount ?? 0]));
  const height = (amount: number) => ({ height: `${(amount / max) * ROOM_FOR_VALUES * 100}%` });

  return (
    <ol className="stats-columns">
      {columns.map((c, i) => (
        <li key={i}>
          <div>
            {c.before && (
              <span className="before" title={c.before.value}>
                <i style={height(c.before.amount)} />
              </span>
            )}
            <span title={c.before && c.value}>
              {!c.before && c.value}
              <i style={height(c.amount)} />
            </span>
          </div>
          <small>{c.label}</small>
        </li>
      ))}
    </ol>
  );
}
