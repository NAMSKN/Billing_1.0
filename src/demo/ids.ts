/**
 * Determinism helpers for the demo: a seeded PRNG, a seeded UUID4-format id
 * generator for seed data, a runtime id generator, and an injectable clock.
 */

export type IdGenerator = () => string;

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock frozen at one instant (tests, deterministic seeding). */
export function fixedClock(iso: string): Clock {
  const at = new Date(iso);
  return { now: () => new Date(at.getTime()) };
}

/** mulberry32: small, fast, deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] from a PRNG. */
export function randomInt(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

/** Picks one element; the list must not be empty. */
export function pick<T>(rand: () => number, items: readonly T[]): T {
  const item = items[Math.floor(rand() * items.length)];
  if (item === undefined) throw new Error('pick() needs a non-empty list');
  return item;
}

function hex(rand: () => number, digits: number): string {
  let out = '';
  for (let i = 0; i < digits; i += 1) out += Math.floor(rand() * 16).toString(16);
  return out;
}

/** Deterministic canonical lowercase UUID4-format ids (version 4, variant 8-b). */
export function seededIdGenerator(seed: number): IdGenerator {
  const rand = mulberry32(seed);
  return () => {
    const variant = (8 + Math.floor(rand() * 4)).toString(16);
    return `${hex(rand, 8)}-${hex(rand, 4)}-4${hex(rand, 3)}-${variant}${hex(rand, 3)}-${hex(rand, 12)}`;
  };
}

/** Runtime ids: crypto.randomUUID (canonical lowercase UUID4). */
export const runtimeIdGenerator: IdGenerator = () => crypto.randomUUID();

/** yyyy-mm-dd (UTC) of an instant. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** ISO timestamp at `time` (HH:MM:SS, UTC) on the day `days` away from `base`. */
export function isoAt(base: Date, days: number, time = '09:00:00'): string {
  return `${shiftDays(base, days)}T${time}.000Z`;
}

/** yyyy-mm-dd of `base` shifted by whole days (UTC). */
export function shiftDays(base: Date, days: number): string {
  const shifted = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return isoDate(shifted);
}
