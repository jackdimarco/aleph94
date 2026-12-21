import { describe, expect, it } from 'vitest';
import { isTouchOnlyDevice, type MatchMediaFn } from './deviceSupport';

describe('isTouchOnlyDevice', () => {
  it('returns true for phones and touch-only tablets without a mouse', () => {
    const matchMedia: MatchMediaFn = (query: string) => ({
      matches: query === '(pointer: coarse)',
    });
    expect(isTouchOnlyDevice(matchMedia)).toBe(true);
  });

  it('returns false for desktop browsers and touchscreen laptops with a fine pointer', () => {
    const desktop: MatchMediaFn = () => ({ matches: false });
    const touchLaptop: MatchMediaFn = (query: string) => ({
      matches: query === '(pointer: coarse)' || query === '(any-pointer: fine)',
    });
    expect(isTouchOnlyDevice(desktop)).toBe(false);
    expect(isTouchOnlyDevice(touchLaptop)).toBe(false);
  });

  it('returns false when matchMedia is unavailable', () => {
    expect(isTouchOnlyDevice(undefined)).toBe(false);
  });
});
