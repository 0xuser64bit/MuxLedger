import { describe, expect, it } from 'vitest';

import { pack } from '../src/lib/client/grains.js';

describe('pack', () => {
  const rect = { x: 10, y: 20, width: 300, height: 40 };

  it.each([1, 7, 4_850, 12_000])('spreads %i grains over the whole rectangle', (count) => {
    const { at, cell } = pack(rect, count);
    const places = Array.from({ length: count }, (_, index) => at(index));
    const xs = places.map(({ x }) => x);
    const ys = places.map(({ y }) => y);
    // Grains are drawn from their centre, so half a cell may be left at each edge.
    const edge = cell / 2 + 1e-6;
    expect(Math.min(...xs) - rect.x).toBeLessThanOrEqual(edge);
    expect(rect.x + rect.width - Math.max(...xs)).toBeLessThanOrEqual(edge);
    expect(Math.min(...ys) - rect.y).toBeLessThanOrEqual(edge);
    expect(rect.y + rect.height - Math.max(...ys)).toBeLessThanOrEqual(edge);
    expect(Math.min(...xs)).toBeGreaterThan(rect.x);
    expect(Math.max(...ys)).toBeLessThan(rect.y + rect.height);
  });

  it('fills from left to right', () => {
    const { at } = pack(rect, 6_000);
    expect(at(0).x).toBeLessThan(at(3_000).x);
    expect(at(3_000).x).toBeLessThan(at(5_999).x);
  });
});
