// Comparing secrets in constant time, whatever their length.
import crypto from 'node:crypto';

const sha = (s: unknown) => crypto.createHash('sha256').update(String(s)).digest();

export const sameSecret = (a: unknown, b: unknown): boolean => crypto.timingSafeEqual(sha(a), sha(b));
