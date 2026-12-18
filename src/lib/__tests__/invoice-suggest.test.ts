import { describe, expect, it } from 'vitest';
import {
  calcGiaDa,
  maSetSig,
  suggestInvoice,
  type SuggestDmThue,
  type SuggestInvRow,
  type SuggestSoTonRow,
} from '@/lib/ho-tro-xuat-hoa-don/suggest';
import { parseDot } from '@/lib/ho-tro-xuat-hoa-don/calc';

function emptyInv(n = 3): SuggestInvRow[] {
  return Array.from({ length: n }, () => ({
    ma: '',
    ten: '',
    sl: '',
    giaChua: '',
    vat: 10,
    giaDa: '',
    lk: { ma: false, sl: false, gia: false },
  }));
}

const sampleDm: SuggestDmThue[] = [
  { ma_thue: 'M01', ten_thue: 'San pham 1', cap1: 'C01', cap2: '', gia_chua_vat: 1_000_000, vat: 10 },
  { ma_thue: 'M02', ten_thue: 'San pham 2', cap1: 'C02', cap2: '', gia_chua_vat: 800_000, vat: 10 },
  { ma_thue: 'M03', ten_thue: 'San pham 3', cap1: 'C03', cap2: '', gia_chua_vat: 500_000, vat: 10 },
  { ma_thue: 'M04', ten_thue: 'San pham 4', cap1: 'C04', cap2: '', gia_chua_vat: 400_000, vat: 10 },
  { ma_thue: 'M05', ten_thue: 'San pham 5', cap1: 'C05', cap2: '', gia_chua_vat: 300_000, vat: 10 },
  { ma_thue: 'M06', ten_thue: 'San pham 6', cap1: 'C06', cap2: '', gia_chua_vat: 250_000, vat: 10 },
  { ma_thue: 'M07', ten_thue: 'San pham 7', cap1: 'C07', cap2: '', gia_chua_vat: 200_000, vat: 10 },
  { ma_thue: 'M08', ten_thue: 'San pham 8', cap1: 'C08', cap2: '', gia_chua_vat: 150_000, vat: 10 },
  { ma_thue: 'M09', ten_thue: 'San pham 9', cap1: 'C09', cap2: '', gia_chua_vat: 120_000, vat: 10 },
  { ma_thue: 'M10', ten_thue: 'San pham 10', cap1: 'C10', cap2: '', gia_chua_vat: 100_000, vat: 10 },
];

const sampleTon: SuggestSoTonRow[] = sampleDm.map((d, idx) => ({
  ma_thue: d.ma_thue,
  cap1: d.cap1,
  thua: 30 - idx * 2, // 30, 28, ..., 12
}));

describe('suggestInvoice — regression & UX scenarios', () => {
  it('happy path: suggests valid items sorted by giaDa desc without exceeding thua', () => {
    const res = suggestInvoice({
      target: 10_000_000,
      inv: emptyInv(3),
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: false,
      seed: 1,
      history: [],
    });

    expect(res.updated).toBe(true);
    expect(res.inv.length).toBe(3);
    for (const r of res.inv) {
      expect(r.ma).toBeTruthy();
      expect(parseDot(r.sl)).toBeGreaterThan(0);
      expect(parseDot(r.giaDa)).toBeGreaterThan(0);
      const ton = sampleTon.find((t) => t.ma_thue === r.ma)!;
      expect(parseDot(r.sl)).toBeLessThanOrEqual(ton.thua);
    }
    // Sorted by giaDa desc
    const prices = res.inv.map((r) => parseDot(r.giaDa));
    expect(prices[0]).toBeGreaterThanOrEqual(prices[1]);
    expect(prices[1]).toBeGreaterThanOrEqual(prices[2]);
  });

  it('repeat clicks (1st, 2nd, 3rd) produce 3 distinct code sets without A->B->A oscillation', () => {
    const r1 = suggestInvoice({
      target: 10_000_000,
      inv: emptyInv(3),
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: false,
      seed: 1,
      history: [],
    });
    const sig1 = maSetSig(r1.inv);

    const r2 = suggestInvoice({
      target: 10_000_000,
      inv: r1.inv,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 2,
      history: r1.nextHistory,
    });
    const sig2 = maSetSig(r2.inv);

    const r3 = suggestInvoice({
      target: 10_000_000,
      inv: r2.inv,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 3,
      history: r2.nextHistory,
    });
    const sig3 = maSetSig(r3.inv);

    expect(r2.updated).toBe(true);
    expect(r3.updated).toBe(true);
    expect(sig2).not.toBe(sig1);
    expect(sig3).not.toBe(sig2);
    expect(sig3).not.toBe(sig1);
  });

  it('allows auto-SL calculation & target recalculation when all rows have lk.ma=true and lk.sl=false', () => {
    const lockedMaInv: SuggestInvRow[] = [
      { ma: 'M01', ten: 'San pham 1', sl: '', giaChua: '1000000', vat: 10, giaDa: String(calcGiaDa(1_000_000, 10)), lk: { ma: true, sl: false, gia: false } },
      { ma: 'M02', ten: 'San pham 2', sl: '', giaChua: '800000', vat: 10, giaDa: String(calcGiaDa(800_000, 10)), lk: { ma: true, sl: false, gia: false } },
      { ma: 'M03', ten: 'San pham 3', sl: '', giaChua: '500000', vat: 10, giaDa: String(calcGiaDa(500_000, 10)), lk: { ma: true, sl: false, gia: false } },
    ];

    const r1 = suggestInvoice({
      target: 12_000_000,
      inv: lockedMaInv,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 1,
      history: [],
    });

    expect(r1.updated).toBe(true);
    expect(r1.inv.map((r) => r.ma)).toEqual(['M01', 'M02', 'M03']);
    expect(r1.inv.every((r) => parseDot(r.sl) > 0)).toBe(true);

    // Change target to 25M and re-run -> quantities must increase
    const tong1 = r1.inv.reduce((s, r) => s + parseDot(r.sl) * parseDot(r.giaDa), 0);
    const r2 = suggestInvoice({
      target: 25_000_000,
      inv: r1.inv,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 2,
      history: [],
    });
    const tong2 = r2.inv.reduce((s, r) => s + parseDot(r.sl) * parseDot(r.giaDa), 0);

    expect(r2.updated).toBe(true);
    expect(tong2).toBeGreaterThan(tong1);
  });

  it('does not overwrite rows when all rows lock both ma and sl', () => {
    const allLocked: SuggestInvRow[] = [
      { ma: 'M01', ten: 'San pham 1', sl: '2', giaChua: '1000000', vat: 10, giaDa: '1100000', lk: { ma: true, sl: true, gia: false } },
      { ma: 'M02', ten: 'San pham 2', sl: '3', giaChua: '800000', vat: 10, giaDa: '880000', lk: { ma: true, sl: true, gia: false } },
    ];
    const res = suggestInvoice({
      target: 10_000_000,
      inv: allLocked,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 1,
      history: [],
    });
    expect(res.updated).toBe(false);
    expect(res.msg).toContain('chốt cả mã và SL');
  });

  it('resets lk.gia (prevents 0d price after suaGiaCuoi) while preserving user-locked lk.sl', () => {
    const invAfterPriceEdit: SuggestInvRow[] = [
      { ma: 'M01', ten: 'San pham 1', sl: '5', giaChua: '1000000', vat: 10, giaDa: '1100000', lk: { ma: false, sl: true, gia: false } },
      { ma: 'M02', ten: 'San pham 2', sl: '2', giaChua: '800000', vat: 10, giaDa: '880000', lk: { ma: false, sl: false, gia: false } },
      { ma: 'M03', ten: 'San pham 3', sl: '3', giaChua: '555000', vat: 10, giaDa: '610500', lk: { ma: false, sl: false, gia: true } },
    ];

    const res = suggestInvoice({
      target: 10_000_000,
      inv: invAfterPriceEdit,
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows: [],
      forKhach: false,
      variant: true,
      seed: 2,
      history: [],
    });

    expect(res.updated).toBe(true);
    // Every suggested row must have valid > 0 price (no 0d bug)
    for (const r of res.inv) {
      expect(parseDot(r.giaDa)).toBeGreaterThan(0);
      expect(parseDot(r.giaChua)).toBeGreaterThan(0);
    }
    // The row with locked sl=5 must still preserve sl=5 and lk.sl=true
    const lockedSlRow = res.inv.find((r) => r.lk.sl);
    expect(lockedSlRow).toBeDefined();
    expect(lockedSlRow?.sl).toBe('5');
  });

  it('never picks two different ma_thue sharing the same cap1 in one invoice', () => {
    const sharedCapDm: SuggestDmThue[] = [
      { ma_thue: 'A1', ten_thue: 'Shared Cap 1 - A', cap1: 'CAP_SHARED', cap2: '', gia_chua_vat: 1_000_000, vat: 10 },
      { ma_thue: 'A2', ten_thue: 'Shared Cap 1 - B', cap1: 'cap_shared', cap2: '', gia_chua_vat: 950_000, vat: 10 },
      { ma_thue: 'B1', ten_thue: 'Other 1', cap1: 'CAP_B', cap2: '', gia_chua_vat: 600_000, vat: 10 },
      { ma_thue: 'C1', ten_thue: 'Other 2', cap1: 'CAP_C', cap2: '', gia_chua_vat: 400_000, vat: 10 },
    ];
    const sharedCapTon: SuggestSoTonRow[] = [
      { ma_thue: 'A1', cap1: 'CAP_SHARED', thua: 50 },
      { ma_thue: 'A2', cap1: 'CAP_SHARED', thua: 50 },
      { ma_thue: 'B1', cap1: 'CAP_B', thua: 20 },
      { ma_thue: 'C1', cap1: 'CAP_C', thua: 20 },
    ];

    const res = suggestInvoice({
      target: 15_000_000,
      inv: emptyInv(3),
      dmThue: sharedCapDm,
      soTon: sharedCapTon,
      khachRows: [],
      forKhach: false,
      variant: false,
      seed: 1,
      history: [],
    });

    expect(res.updated).toBe(true);
    const pickedCaps = res.inv
      .map((r) => sharedCapDm.find((d) => d.ma_thue === r.ma)?.cap1.toUpperCase())
      .filter(Boolean);
    expect(new Set(pickedCaps).size).toBe(pickedCaps.length);
  });

  it('forKhach mode prioritizes customer items and falls back with clear note when customer items have 0 surplus', () => {
    const khachRows = [
      { ma_thue: 'M08', ten_thue: 'San pham 8' },
      { ma_thue: 'M08', ten_thue: 'San pham 8' }, // duplicate
      { ma_thue: 'M09', ten_thue: 'San pham 9' },
      { ma_thue: 'M10', ten_thue: 'San pham 10' },
    ];

    const r1 = suggestInvoice({
      target: 5_000_000,
      inv: emptyInv(3),
      dmThue: sampleDm,
      soTon: sampleTon,
      khachRows,
      forKhach: true,
      variant: true,
      seed: 1,
      history: [],
    });
    expect(r1.updated).toBe(true);
    // Should include at least one of the customer's items
    expect(r1.inv.some((r) => ['M08', 'M09', 'M10'].includes(r.ma))).toBe(true);

    // Now test fallback when customer items all have thua = 0
    const zeroKhachTon = sampleTon.map((t) =>
      ['M08', 'M09', 'M10'].includes(t.ma_thue) ? { ...t, thua: 0 } : t,
    );
    const rFallback = suggestInvoice({
      target: 5_000_000,
      inv: emptyInv(3),
      dmThue: sampleDm,
      soTon: zeroKhachTon,
      khachRows,
      forKhach: true,
      variant: true,
      seed: 1,
      history: [],
    });
    expect(rFallback.updated).toBe(true);
    expect(rFallback.msg).toContain('hết thừa nên gợi ý từ mã còn thừa');
  });
});
