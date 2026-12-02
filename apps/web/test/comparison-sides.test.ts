import { describe, expect, it } from 'vitest';
import {
  assignSide,
  defaultSides,
  reconcileSides,
  resolveSides,
  swapSides,
} from '../src/lib/comparison-sides';

const visible = ['alpha', 'beta', 'gamma'];

describe('defaultSides', () => {
  it('puts the first two visible Models on the two sides', () => {
    expect(defaultSides(visible)).toEqual({ left: 'alpha', right: 'beta' });
  });

  it('leaves the right side empty when only one Model is visible', () => {
    expect(defaultSides(['alpha'])).toEqual({ left: 'alpha', right: null });
  });

  it('has two empty sides when nothing is visible', () => {
    expect(defaultSides([])).toEqual({ left: null, right: null });
  });
});

describe('resolveSides', () => {
  it('reads an explicit ?l and ?r pair', () => {
    expect(resolveSides({ l: 'gamma', r: 'beta' }, visible)).toEqual({
      left: 'gamma',
      right: 'beta',
    });
  });

  it('takes the first value when a parameter repeats', () => {
    expect(resolveSides({ l: ['gamma', 'beta'], r: 'beta' }, visible)).toEqual({
      left: 'gamma',
      right: 'beta',
    });
  });

  it('falls back to the next visible Model when ?r is missing', () => {
    expect(resolveSides({ l: 'gamma' }, visible)).toEqual({
      left: 'gamma',
      right: 'alpha',
    });
  });

  it('keeps an explicit right side and derives the default left', () => {
    expect(resolveSides({ r: 'gamma' }, visible)).toEqual({
      left: 'alpha',
      right: 'gamma',
    });
  });

  it('reads a legacy ?model as the right side when l/r are absent', () => {
    expect(resolveSides({ model: 'gamma' }, visible)).toEqual({
      left: 'alpha',
      right: 'gamma',
    });
  });

  it('does not duplicate a legacy ?model that is already the default left', () => {
    expect(resolveSides({ model: 'alpha' }, visible)).toEqual({
      left: 'alpha',
      right: 'beta',
    });
  });

  it('uses ?model as the right side when ?r is unknown', () => {
    expect(
      resolveSides({ l: 'gamma', r: 'missing', model: 'beta' }, visible),
    ).toEqual({ left: 'gamma', right: 'beta' });
  });

  it('uses ?model as the right side when ?l is unknown', () => {
    expect(resolveSides({ l: 'missing', model: 'gamma' }, visible)).toEqual({
      left: 'alpha',
      right: 'gamma',
    });
  });

  it('derives the left side when only ?r is known', () => {
    expect(resolveSides({ r: 'beta' }, visible)).toEqual({
      left: 'alpha',
      right: 'beta',
    });
  });

  it('never puts the same Model on both sides', () => {
    expect(resolveSides({ l: 'beta', r: 'beta' }, visible)).toEqual({
      left: 'beta',
      right: 'gamma',
    });
    expect(resolveSides({ l: 'gamma', r: 'gamma' }, visible)).toEqual({
      left: 'gamma',
      right: 'alpha',
    });
  });

  it('ignores an unknown pair and a retired legacy Model', () => {
    expect(
      resolveSides({ l: 'missing', r: 'gone', model: 'retired' }, visible),
    ).toEqual({ left: 'alpha', right: 'beta' });
  });
});

describe('assignSide', () => {
  const pair = { left: 'alpha', right: 'beta' };

  it('sets the chosen side when the Model is not on the other side', () => {
    expect(assignSide(pair, 'left', 'gamma')).toEqual({
      left: 'gamma',
      right: 'beta',
    });
    expect(assignSide(pair, 'right', 'gamma')).toEqual({
      left: 'alpha',
      right: 'gamma',
    });
  });

  it('leaves the pair alone when the Model is already on that side', () => {
    expect(assignSide(pair, 'left', 'alpha')).toEqual(pair);
  });

  it('swaps the sides when the Model is on the other side', () => {
    expect(assignSide(pair, 'left', 'beta')).toEqual({
      left: 'beta',
      right: 'alpha',
    });
    expect(assignSide(pair, 'right', 'alpha')).toEqual({
      left: 'beta',
      right: 'alpha',
    });
  });
});

describe('swapSides', () => {
  it('exchanges the two sides', () => {
    expect(swapSides({ left: 'alpha', right: 'beta' })).toEqual({
      left: 'beta',
      right: 'alpha',
    });
  });

  it('keeps an empty side empty', () => {
    expect(swapSides({ left: 'alpha', right: null })).toEqual({
      left: null,
      right: 'alpha',
    });
  });
});

describe('reconcileSides', () => {
  it('keeps a valid pair untouched', () => {
    expect(reconcileSides({ left: 'gamma', right: 'beta' }, visible)).toEqual({
      left: 'gamma',
      right: 'beta',
    });
  });

  it('replaces a Model that is no longer visible', () => {
    expect(reconcileSides({ left: 'gone', right: 'gamma' }, visible)).toEqual({
      left: 'alpha',
      right: 'gamma',
    });
    expect(reconcileSides({ left: 'alpha', right: 'gone' }, visible)).toEqual({
      left: 'alpha',
      right: 'beta',
    });
  });

  it('fills the default pair when both sides are unknown', () => {
    expect(reconcileSides({ left: 'gone', right: 'lost' }, visible)).toEqual({
      left: 'alpha',
      right: 'beta',
    });
  });

  it('refuses to duplicate a Model across sides', () => {
    expect(reconcileSides({ left: 'alpha', right: 'alpha' }, visible)).toEqual({
      left: 'alpha',
      right: 'beta',
    });
  });

  it('moves a lone Model back to the left side', () => {
    expect(reconcileSides({ left: null, right: 'alpha' }, ['alpha'])).toEqual({
      left: 'alpha',
      right: null,
    });
  });
});
