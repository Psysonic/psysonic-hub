// Rooms: one per music server + account (docs/PROTOCOL.md, "Rooms"). Players whose server keys overlap,
// directly or through further players, share a room; each room plays on its own.

export interface RoomMember {
  id: string;
  /** The server keys the player reported (see "Server keys"); none = it did not say. */
  server: string[];
  /** The name the user gave this server in the app. */
  serverName?: string;
}

export interface Room {
  id: string;
  /** The serverName of the room's earliest player that sent one. */
  name?: string;
  /** Set when several rooms carry the same name: 1, 2, … in room order. */
  n?: number;
  /** Player ids, in the order the players were given (earliest connected first). */
  members: string[];
}

/** Players that send no server keys share this room. */
export const NO_KEYS_ROOM = 'r-none';
const NAME_MAX = 40;

/** What a device may send as its server's name: text, trimmed, without control characters, at most 40 characters. */
export function cleanServerName(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const name = v.replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return name || undefined;
}

/**
 * Groups players into rooms, ordered by each room's earliest player. With the server check off
 * (`serverCheck` false) every player is in one room.
 */
export function groupRooms(players: RoomMember[], serverCheck = true): Room[] {
  const parent = players.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const unite = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const holder = new Map<string, number>(); // key -> first player that reported it
  let keyless = -1;
  players.forEach((p, i) => {
    if (!serverCheck) return unite(0, i);
    if (!p.server.length) {
      if (keyless < 0) keyless = i;
      return unite(keyless, i);
    }
    for (const key of p.server) {
      const other = holder.get(key);
      if (other === undefined) holder.set(key, i);
      else unite(other, i);
    }
  });

  const byRoot = new Map<number, number[]>();
  players.forEach((_, i) => {
    const root = find(i);
    byRoot.set(root, [...(byRoot.get(root) ?? []), i]);
  });

  const rooms = [...byRoot.values()].map((indexes): Room => {
    const keys = indexes.flatMap((i) => players[i].server).sort();
    const name = indexes.map((i) => players[i].serverName).find((n) => n);
    return {
      id: keys.length ? `r-${keys[0].slice(0, 12)}` : NO_KEYS_ROOM,
      ...(name ? { name } : {}),
      members: indexes.map((i) => players[i].id),
    };
  });
  return numberSameNames(rooms);
}

/** Rooms that share a name (without case and surrounding spaces; no name counts as one name) get 1, 2, …. */
export function numberSameNames(rooms: Room[]): Room[] {
  const label = (r: Room) => r.name?.trim().toLowerCase() ?? '';
  const count = new Map<string, number>();
  for (const r of rooms) count.set(label(r), (count.get(label(r)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return rooms.map((r) => {
    if (count.get(label(r))! < 2) return r;
    const n = (seen.get(label(r)) ?? 0) + 1;
    seen.set(label(r), n);
    return { ...r, n };
  });
}
