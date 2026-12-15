import { describe, it, expect } from 'vitest';
import { calcGiaChua, calcGiaDa, fmtDot, parseDot, tuneSL } from '@/lib/ho-tro-xuat-hoa-don/calc';

describe('ho-tro-xuat-hoa-don calc helpers', () => {
  it('parseDot handles formatted thousand separators, DB decimals, and negatives', () => {
    expect(parseDot('1.435.185')).toBe(1435185);
    expect(parseDot('1435185.19')).toBe(1435185);
    expect(parseDot('1435185.75')).toBe(1435186);
    expect(parseDot('-12.500')).toBe(-12500);
    expect(parseDot('-120.4')).toBe(-120);
    expect(parseDot(null)).toBe(0);
    expect(parseDot('')).toBe(0);
  });

  it('fmtDot does not multiply DB decimal strings by 100 and preserves negatives', () => {
    expect(fmtDot('1435185.19')).toBe('1.435.185');
    expect(fmtDot(1000000)).toBe('1.000.000');
    expect(fmtDot(-25000)).toBe('-25.000');
    expect(fmtDot('')).toBe('');
    expect(fmtDot(null)).toBe('');
  });

  it('calcGiaDa and calcGiaChua round consistently', () => {
    expect(calcGiaDa(100000, 10)).toBe(110000);
    expect(calcGiaDa(100000, 8)).toBe(108000);
    expect(calcGiaChua(110000, 10)).toBe(100000);
    expect(calcGiaChua(108000, 8)).toBe(100000);
  });

  it('tuneSL moves unlocked quantities closer to target without dropping below 1', () => {
    const inv = [
      { sl: '1', giaDa: '500000', lk: { sl: false } },
      { sl: '1', giaDa: '100000', lk: { sl: false } },
    ];
    tuneSL(1200000, inv, [0, 1]);
    const total = inv.reduce((s, r) => s + parseDot(r.sl) * parseDot(r.giaDa), 0);
    expect(total).toBe(1200000);
    expect(parseDot(inv[0].sl)).toBeGreaterThanOrEqual(1);
    expect(parseDot(inv[1].sl)).toBeGreaterThanOrEqual(1);
  });
});
