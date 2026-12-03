import { describe, expect, it } from 'vitest';
import { ORB_HOP_SECONDS, ORB_HOVER, orbHopInto } from '../worm/orbHop.js';
import { PARITY_ORB_GEOMETRIES as geometries } from '../worm/parityOrbGeometries.js';

const pose = (fraction, phase = 0, mix = 1, compact = false) =>
  orbHopInto({}, fraction * ORB_HOP_SECONDS, phase, mix, compact);

describe('parity pickup hop', () => {
  it('compresses near the tile and stretches into a distinct airborne arc', () => {
    const landing = pose(0);
    const apex = pose(0.5);
    expect(apex.hover - landing.hover).toBeCloseTo(0.32);
    expect(landing.height).toBeLessThan(1);
    expect(landing.width).toBeGreaterThan(1);
    expect(apex.height).toBeGreaterThan(1);
    expect(pose(1)).toEqual(landing);
    expect(pose(0.2).hover).toBeCloseTo(pose(0.8).hover);
  });

  it('keeps dense fields quieter and offsets neighboring pickups', () => {
    expect(pose(0.5, 0, 1, true).hover).toBeLessThan(pose(0.5).hover);
    expect(pose(0, 0.5)).toEqual(pose(0.5));
  });

  it('blends from the unmodified hover pose without a spawn jump', () => {
    expect(pose(0.38, 0, 0)).toEqual({ hover: ORB_HOVER, width: 1, height: 1 });
    const blended = pose(0.5, 0, 0.5);
    expect(blended.hover).toBeCloseTo((pose(0.5).hover + ORB_HOVER) / 2);
  });

  it('uses a visible faceted core with fewer triangles than the old sphere', () => {
    for (const { innerCore } of Object.values(geometries)) {
      expect(innerCore.attributes.position.count / 3).toBe(80);
      const { normal } = innerCore.attributes;
      expect(normal.getX(0)).toBeCloseTo(normal.getX(1));
      expect(normal.getY(0)).toBeCloseTo(normal.getY(2));
      expect(normal.getZ(0)).not.toBeCloseTo(normal.getZ(3));
    }
  });
});
