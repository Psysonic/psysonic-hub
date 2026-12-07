import { ratePassword } from '../../../shared/passwordRules.ts';

// Letters and digits that cannot be mistaken for each other (no 0/O, 1/l/I).
export const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const GROUPS = 5;
const GROUP_LENGTH = 4;
// Random numbers at or above this would favour the first letters; they are drawn again.
const LIMIT = Math.floor(2 ** 32 / ALPHABET.length) * ALPHABET.length;

type Random = (count: number) => Uint32Array;
const cryptoRandom: Random = (count) => crypto.getRandomValues(new Uint32Array(count));

/** One random draw, in easy-to-read groups: Kj7q-Wm2x-Tz9p-Rb4c-Hn6v. */
function draw(random: Random): string {
  const picked: string[] = [];

  while (picked.length < GROUPS * GROUP_LENGTH) {
    for (const n of random(GROUPS * GROUP_LENGTH)) {
      if (n < LIMIT && picked.length < GROUPS * GROUP_LENGTH) picked.push(ALPHABET[n % ALPHABET.length]);
    }
  }

  const groups: string[] = [];
  for (let i = 0; i < GROUPS; i++) groups.push(picked.slice(i * GROUP_LENGTH, (i + 1) * GROUP_LENGTH).join(''));
  return groups.join('-');
}

const isStrong = (password: string) => {
  const { strength, problem } = ratePassword(password);
  return strength === 4 && !problem;
};

/**
 * A strong random password for the page to suggest. A draw the page would rate less than strong is drawn again:
 * runs like "AAA" are left out when rating, which happens in about 1 of 40,000 draws.
 */
export function suggestPassword(random: Random = cryptoRandom): string {
  let password: string;
  do password = draw(random);
  while (!isStrong(password));
  return password;
}
