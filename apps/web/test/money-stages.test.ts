import { describe, expect, it } from 'vitest';

import {
  IN_WINDOW,
  REFUNDING,
  ROLLING,
  SETTLING,
  SPOT_SIZE,
  STILL,
} from '../src/lib/client/grains.js';
import { moneyStages, rollingBlocks, sheetPitch } from '../src/lib/client/money-stages.js';
import { GRAIN_COUNTS, GRAIN_EXITS } from '../src/lib/replay.js';

const TOTAL = GRAIN_COUNTS.reduce((sum, count) => sum + count, 0);
const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const view = { width: 1440, height: 900 };
const rects = {
  bars: GRAIN_COUNTS.map((count, index) => box(60, 1200 + index * 100, count / 20, 60)),
  recorded: box(60, 2200, 1300, 130),
  held: box(60, 2400, 1300, 130),
  pile: box(60, 3200, 400, 280),
  accounts: box(500, 3200, 400, 280),
  contract: box(940, 3200, 400, 280),
  kept: box(80, 5200, 54, 54),
  rail: box(0, 6200, 1440, 190),
};
const letters = (count: number, y: number) =>
  Array.from({ length: count }, (_, index) => ({ x: 60 + (index % 400) * 3, y: y + index / 400 }));
const stages = moneyStages(
  GRAIN_COUNTS,
  GRAIN_EXITS,
  rects,
  view,
  { shared: letters(20_000, 4200), own: [letters(6_000, 4500), letters(5_000, 4500)], size: 2 },
  1,
);

const spotsOf = (spots: Float32Array) =>
  Array.from({ length: spots.length / SPOT_SIZE }, (_, grain) => {
    const [x = NaN, y = NaN, order = NaN, tint = NaN, kind = NaN] = spots.subarray(
      grain * SPOT_SIZE,
      (grain + 1) * SPOT_SIZE,
    );
    return { x, y, order, tint, kind };
  });

describe('moneyStages', () => {
  it('gives every grain a place in every stage', () => {
    expect(stages).toHaveLength(7);
    for (const { spots, copy, turns } of stages) {
      for (const values of [spots, copy, ...(turns ?? [])]) {
        if (!values) continue;
        expect(values).toHaveLength(TOTAL * SPOT_SIZE);
        expect(values.every(Number.isFinite)).toBe(true);
      }
      // A later order would leave the grain behind when its stage has arrived.
      expect(
        Math.max(...[...new Set(spotsOf(spots).map(({ order }) => order))]),
      ).toBeLessThanOrEqual(1);
    }
  });

  it('sends out exactly what was settled and refunded', () => {
    const kinds = spotsOf(stages[4]?.spots ?? new Float32Array()).map(({ kind }) => kind);
    const grains = (wanted: number) => kinds.filter((kind) => kind === wanted).length;
    expect(grains(SETTLING)).toBe(GRAIN_EXITS.settled);
    expect(grains(REFUNDING)).toBe(GRAIN_EXITS.refunded);
    expect(grains(STILL)).toBe(GRAIN_EXITS.kept);
  });

  it('refunds only grains of the invoice that was overpaid', () => {
    const start = GRAIN_COUNTS.slice(0, GRAIN_EXITS.refundedInvoice).reduce((a, b) => a + b, 0);
    const end = start + (GRAIN_COUNTS[GRAIN_EXITS.refundedInvoice] ?? 0);
    spotsOf(stages[4]?.spots ?? new Float32Array()).forEach(({ kind }, grain) => {
      if (kind === REFUNDING) expect(grain >= start && grain < end).toBe(true);
    });
  });

  it('keeps the shared part of the address still when the invoice changes', () => {
    const [first, second] = (stages[3]?.turns ?? []).map(spotsOf);
    const moved = first?.filter(({ x, y }, grain) => {
      const next = second?.[grain];
      return next?.x !== x || next.y !== y;
    });
    expect(moved?.length).toBeGreaterThan(0);
    expect(moved?.every(({ tint }) => tint === 0)).toBe(true);
  });

  it('rolls each payment as one block', () => {
    const kinds = spotsOf(stages[5]?.spots ?? new Float32Array()).map(({ kind }) => kind);
    GRAIN_COUNTS.forEach((count, invoice) => {
      expect(kinds.filter((kind) => kind === ROLLING + invoice)).toHaveLength(count);
    });
    const sides = rollingBlocks(rects.rail, GRAIN_COUNTS);
    expect(Math.max(...sides) * Math.SQRT2).toBeCloseTo(rects.rail.height);
  });

  it('ends with a sheet in the window', () => {
    const spots = spotsOf(stages[6]?.spots ?? new Float32Array());
    expect(spots.every(({ kind }) => kind === IN_WINDOW)).toBe(true);
  });
});

describe('sheetPitch', () => {
  it.each([
    [390, 844, 2],
    [1440, 900, 1],
    [1440, 900, 2],
    [3840, 2160, 1],
  ])('covers a window of %i by %i at ratio %i', (width, height, ratio) => {
    const pitch = sheetPitch({ width, height }, TOTAL, ratio);
    expect(Number.isInteger(pitch * ratio)).toBe(true);
    expect(Math.ceil(width / pitch) * Math.ceil(height / pitch)).toBeLessThanOrEqual(TOTAL);
  });
});
