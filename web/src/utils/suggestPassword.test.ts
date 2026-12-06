import { expect, it } from 'vitest';

import { ratePassword } from '../../../shared/passwordRules.ts';
import { suggestPassword } from './suggestPassword.ts';

const SHAPE = /^[a-km-zA-HJ-NP-Z2-9]{4}(-[a-km-zA-HJ-NP-Z2-9]{4}){4}$/;

it('suggests five groups of four characters that cannot be mistaken for each other', () => {
  for (let i = 0; i < 200; i++) expect(suggestPassword()).toMatch(SHAPE);
});

it('only suggests passwords the hub accepts and rates strong', () => {
  for (let i = 0; i < 200; i++) expect(ratePassword(suggestPassword())).toEqual({ strength: 4, problem: null });
});

it('draws again instead of favouring the first letters', () => {
  // The first draw is all numbers that would wrap around the alphabet unevenly; they must be skipped.
  let call = 0;
  const random = (count: number) => new Uint32Array(count).fill(call++ === 0 ? 2 ** 32 - 1 : 0);
  expect(suggestPassword(random)).toBe('aaaa-aaaa-aaaa-aaaa-aaaa');
  expect(call).toBe(2);
});
