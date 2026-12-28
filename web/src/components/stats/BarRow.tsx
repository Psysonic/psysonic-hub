/** One line of a ranking: name, listens and a bar relative to the first one. */
export function BarRow({
  place,
  name,
  detail,
  value,
  share,
}: {
  /** Left out where the order is no ranking. */
  place?: number;
  name: string;
  detail?: string;
  value: string;
  /** 0 to 1. */
  share: number;
}) {
  return (
    <li className="stats-row">
      <span className="stats-place">{place}</span>
      <strong title={detail ? `${name} · ${detail}` : name}>
        {name} {detail && <small>{detail}</small>}
      </strong>
      <span>{value}</span>
      <span className="stats-bar" style={{ width: `${share * 100}%` }} aria-hidden="true" />
    </li>
  );
}
