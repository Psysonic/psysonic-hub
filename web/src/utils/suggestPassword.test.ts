import { expect, it } from 'vitest';

import { ratePassword } from '../../../shared/passwordRules.ts';
import { ALPHABET, suggestPassword } from './suggestPassword.ts';

const SHAPE = /^[a-km-zA-HJ-NP-Z2-9]{4}(-[a-km-zA-HJ-NP-Z2-9]{4}){4}$/;
const STRONG = { strength: 4, problem: null };

/** A random source that draws the given passwords in turn (each as the alphabet positions of its characters). */
function draws(...passwords: (string | 'skip')[]) {
  const random = (count: number) => {
    const next = passwords[random.calls++];
    if (next === 'skip') return new Uint32Array(count).fill(2 ** 32 - 1); // numbers that would favour the first letters
    return Uint32Array.from([...next.replaceAll('-', '')].map((c) => ALPHABET.indexOf(c)));
  };

  random.calls = 0;
  return random;
}

it('suggests five groups of four characters that cannot be mistaken for each other', () => {
  for (let i = 0; i < 200; i++) expect(suggestPassword()).toMatch(SHAPE);
});

it('never suggests a password the page would rate less than strong: a weaker draw is drawn again', () => {
  // A real draw: "AAA" and "Ddd"-like runs are left out when rating, so this one is only strength 3.
  const weak = 'P6Fb-NhkP-AAAz-qmtz-DddZ';
  const strong = 'Kj7q-Wm2x-Tz9p-Rb4c-Hn6v';
  expect(ratePassword(weak)).toEqual({ strength: 3, problem: null });
  expect(ratePassword(strong)).toEqual(STRONG);

  const random = draws(weak, strong);
  expect(suggestPassword(random)).toBe(strong);
  expect(random.calls).toBe(2);
});

it('draws again instead of favouring the first letters', () => {
  const random = draws('skip', 'Kj7q-Wm2x-Tz9p-Rb4c-Hn6v');
  expect(suggestPassword(random)).toBe('Kj7q-Wm2x-Tz9p-Rb4c-Hn6v');
  expect(random.calls).toBe(2);
});

it('only suggests passwords the hub accepts and rates strong', () => {
  for (let i = 0; i < 200; i++) expect(ratePassword(suggestPassword())).toEqual(STRONG);
});
