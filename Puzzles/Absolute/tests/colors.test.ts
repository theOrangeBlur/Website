import { describe, expect, it } from 'vitest';
import { DEFAULT_COLORS, derive, hexToHsv, HOLIDAY_COLORS, HOLIDAY_NAMES, hsvToHex, isHoliday, problem, swapPlain, swapWords, tooSimilar } from '../src/ui/colors';

describe('custom colors', () => {
  it('derives shades close to the hand-picked red and blue ones', () => {
    const near = (x: string, y: string) => {
      const d = [1, 3, 5].map((i) => Math.abs(parseInt(x.slice(i, i + 2), 16) - parseInt(y.slice(i, i + 2), 16)));
      return Math.max(...d) <= 16;
    };
    expect(near(derive('#e0463b').tint, '#5c2723')).toBe(true);
    expect(near(derive('#2f6fdc').tint, '#1f3358')).toBe(true);
    expect(near(derive('#e0463b').text, '#f0675d')).toBe(true);
  });

  it('accepts red and blue, rejects look-alikes and colors lost on the page', () => {
    expect(problem(DEFAULT_COLORS)).toBeNull();
    expect(problem({ a: '#22aa44', b: '#ff8800' })).toBeNull();
    expect(tooSimilar('#e0463b', '#e44a40')).toBe(true);
    expect(problem({ a: '#e0463b', b: '#e44a40' })).not.toBeNull();
    expect(problem({ a: '#101010', b: '#2f6fdc' })).not.toBeNull(); // too dark
    expect(problem({ a: '#e5e0d8', b: '#2f6fdc' })).not.toBeNull(); // the black-clue color
    expect(problem({ a: 'red', b: '#2f6fdc' })).not.toBeNull();
  });

  it('renames red and blue as hot and cold, whole words only', () => {
    expect(swapWords('Row 3 needs 2 red, so blue is out.')).toEqual([
      'Row 3 needs 2 ',
      { cls: 't-red', text: 'hot' },
      ', so ',
      { cls: 't-blue', text: 'cold' },
      ' is out.',
    ]);
    expect(swapPlain('Red ✕: not red')).toBe('Hot ✕: not hot');
    expect(swapPlain('Tap fills blue (key 2)')).toBe('Tap fills cold (key 2)');
    expect(swapPlain('reduced bluebird')).toBe('reduced bluebird');
  });

  it('goes red and green on Christmas 2026 only', () => {
    expect([20261224, 20261225, 20261226, 20271225].map((k) => isHoliday(k))).toEqual([false, true, false, false]);
    expect(problem(HOLIDAY_COLORS)).toBeNull();
    expect(swapPlain('Blue ✕: not blue, so red', HOLIDAY_NAMES)).toBe('Green ✕: not green, so red');
  });

  it('round-trips colors through HSV for the picker', () => {
    for (const c of ['#e0463b', '#2f6fdc', '#1d8316', '#ffffff', '#000000', '#808080']) {
      const { h, s, v } = hexToHsv(c);
      expect(hsvToHex(h, s, v)).toBe(c);
    }
  });
});
