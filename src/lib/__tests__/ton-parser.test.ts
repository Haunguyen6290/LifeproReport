import { describe, expect, it } from 'vitest';
import { parseExcelNum, parseTKByHeader, parseTongHopByHeader } from '@/lib/ho-tro-xuat-hoa-don/ton-parser';

describe('ton-parser — header-driven Excel parsing', () => {
  it('parses Vietnamese and US formatted numbers accurately (including 0.500, 1,094, spaces)', () => {
    expect(parseExcelNum('54,00')).toBe(54);
    expect(parseExcelNum('292.00')).toBe(292);
    expect(parseExcelNum('514.000,00')).toBe(514000);
    expect(parseExcelNum('1.094')).toBe(1094);
    expect(parseExcelNum('1,094')).toBe(1094);
    expect(parseExcelNum('1,094.5')).toBe(1094.5);
    expect(parseExcelNum('0.500')).toBe(0.5);
    expect(parseExcelNum('514 000')).toBe(514000);
    expect(parseExcelNum('-')).toBe(0);
    expect(parseExcelNum('—')).toBe(0);
    expect(parseExcelNum(null)).toBe(0);
  });

  it('Odoo Tồn thực (NEW layout with Chính sách mua hàng): picks Cuối kỳ → Số lượng (col M), NOT Xuất → Giá trị (col L)', () => {
    const raw: unknown[][] = [
      [],
      [null, null, null, null, null, null, 'TỔNG HỢP NHẬP - XUẤT - TỒN'],
      [null, null, null, null, null, null, 'Từ ngày: 2026-12-23 đến ngày: 2026-12-23'],
      [],
      // Row 5 (index 4): parent merged headers
      [
        'Mã số', 'Mặt hàng', 'Chính sách\nmua hàng', 'Đvt', 'Giá bán_BL', 'Giá bán_BB',
        'Đầu kỳ', null, 'Nhập', null, 'Xuất', null, 'Cuối kỳ', null,
        'Mã nhóm vật tư', 'Tên nhóm vật tư', 'Mã vật tư gốc', 'Hãng sản xuất', 'Loại xe mặc định', 'Giữ trước', 'Khả dụng',
      ],
      // Row 6 (index 5): sub-headers
      [
        null, null, null, null, null, null,
        'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị',
        null, null, null, null, null, null, null,
      ],
      // Row 7 (index 6): column numbers
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
      // Row 8 (index 7): summary row LIFE PRO
      [null, 'LIFE PRO', null, null, null, null, 95328, 11739307953, 1, 431758, 58, 1880519, 95271, 11737859192, null, null, null, null, null, 1146, 94125],
      // Data rows: col L (idx 11) = Xuất Giá trị = 3674829.865; col M (idx 12) = Cuối kỳ SL = 45; col U (idx 20) = Khả dụng = 40
      ['F3ULTRANEWH4', 'Bóng đèn F3 Ultra H4', null, 'Bộ', null, 500000, 50, 10000000, 0, 0, 5, 3674829.865, 45, 9000000, 'LED', 'LED', 'F3', 'LP', 'Car', 5, 40],
      ['365P215W12V', 'Bóng hậu', null, 'Bóng', null, 20000, '1.094', '9.256.126', 0, 0, 0, 0, '1.094', '9.256.126', 'BONG', 'Bong', '365', '365', 'Acc', 0, '1.094'],
    ];

    const res = parseTongHopByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.headerRow).toBe(5);
    const slCol = res.columns.find((c) => c.role === 'SL tồn');
    expect(slCol?.colLetter).toBe('M');
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toEqual({ ma: 'F3ULTRANEWH4', ten: 'Bóng đèn F3 Ultra H4', sl: 45 });
    expect(res.rows[1]).toEqual({ ma: '365P215W12V', ten: 'Bóng hậu', sl: 1094 });
    expect(res.anomaliesTotal).toBe(0);
  });

  it('Odoo Tồn thực (OLD layout without Chính sách mua hàng): still picks Cuối kỳ → Số lượng (col L)', () => {
    const raw: unknown[][] = [
      ['Mã số', 'Mặt hàng', 'Đvt', 'Giá bán_BL', 'Giá bán_BB', 'Đầu kỳ', null, 'Nhập', null, 'Xuất', null, 'Cuối kỳ', null],
      [null, null, null, null, null, 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị', 'Số lượng', 'Giá trị'],
      ['M01', 'Hang 1', 'Cai', 0, 0, 10, 100, 0, 0, 2, 20, 8, 80],
    ];
    const res = parseTongHopByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.columns.find((c) => c.role === 'SL tồn')?.colLetter).toBe('L');
    expect(res.rows[0]).toEqual({ ma: 'M01', ten: 'Hang 1', sl: 8 });
  });

  it('Odoo Tồn thực fallback to Khả dụng when staff removed Cuối kỳ columns', () => {
    const raw: unknown[][] = [
      ['Mã số', 'Mặt hàng', 'Khả dụng'],
      ['M01', 'Hang 1', 15],
    ];
    const res = parseTongHopByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.columns.find((c) => c.role === 'SL tồn')?.colLetter).toBe('C');
    expect(res.rows[0]).toEqual({ ma: 'M01', ten: 'Hang 1', sl: 15 });
  });

  it('MISA Tồn thuế (full layout): reads Mã, Tên, Số lượng tồn, Đơn giá bán 1, Thuế suất GTGT', () => {
    const raw: unknown[][] = [
      [null, null, 'DANH SÁCH HÀNG HÓA, DỊCH VỤ'],
      [],
      ['STT', 'Mã', 'Tên', 'Số lượng tồn', 'Mã kho ngầm định', 'Đơn giá bán 1', 'Thuế suất\nGTGT', 'GB BG VAT'],
      [780, '2022- L566', 'Bộ cảm biến cảnh báo', '54,00', '156', '514.000,00', '8', '555.000'],
      [783, '2022-L906', 'Dây sạc pin', '292.00', '156', '8.500,00', '8', '9.000'],
      [805, '2024-ECO05', 'Màng phim cửa sổ', '4,00', '156', null, '10', '-'],
    ];
    const res = parseTKByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hasTenCol).toBe(true);
    expect(res.rows).toHaveLength(3);
    expect(res.rows[0]).toEqual({ ma: '2022- L566', ten: 'Bộ cảm biến cảnh báo', sl: 54, gia: 514000, vat: 8 });
    expect(res.rows[1]).toEqual({ ma: '2022-L906', ten: 'Dây sạc pin', sl: 292, gia: 8500, vat: 8 });
    expect(res.rows[2]).toEqual({ ma: '2024-ECO05', ten: 'Màng phim cửa sổ', sl: 4, gia: null, vat: 10 });
  });

  it('MISA Tồn thuế WITHOUT Tên column (staff deleted column C): does NOT misread Mã kho 156 as SL', () => {
    const raw: unknown[][] = [
      ['STT', 'Mã', 'Số lượng tồn', 'Mã kho ngầm định', 'Đơn giá bán 1', 'Thuế suất GTGT', 'GB BG VAT'],
      [780, '2022- L566', '54,00', '156', '514.000,00', '8', '555.000'],
    ];
    const res = parseTKByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hasTenCol).toBe(false);
    expect(res.columns.find((c) => c.role === 'SL tồn')?.colLetter).toBe('C');
    expect(res.columns.find((c) => c.role === 'Đơn giá')?.colLetter).toBe('E');
    expect(res.columns.find((c) => c.role === 'VAT%')?.colLetter).toBe('F');
    expect(res.rows[0]).toEqual({ ma: '2022- L566', ten: '', sl: 54, gia: 514000, vat: 8 });
  });

  it('rejects files missing required headers instead of silently guessing wrong columns', () => {
    const badThuc = parseTongHopByHeader([
      ['Mã số', 'Mặt hàng', 'Giá trị'],
      ['M01', 'Hang 1', 5000000],
    ]);
    expect(badThuc.ok).toBe(false);

    const badThue = parseTKByHeader([
      ['STT', 'Mã', 'Mã kho ngầm định'],
      [1, 'M01', '156'],
    ]);
    expect(badThue.ok).toBe(false);
  });

  it('flags abnormal huge/decimal quantities in anomalies', () => {
    const raw: unknown[][] = [
      ['Mã số', 'Mặt hàng', 'Cuối kỳ'],
      [null, null, 'Số lượng'],
      ['F3ULTRANEWH4', 'LED', 3674829.865],
      ['NORMAL', 'OK', 45],
    ];
    const res = parseTongHopByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.anomaliesTotal).toBe(1);
    expect(res.anomalies[0].ma).toBe('F3ULTRANEWH4');
  });

  it('handles Excel percentage VAT (0.08, 0.1, "8%"), em-dash/0 price, and TONG* part codes', () => {
    const raw: unknown[][] = [
      ['STT', 'Mã', 'Tên', 'Số lượng tồn', 'Đơn giá', 'Đơn giá bán 1', 'Thuế suất GTGT'],
      [1, 'TONGPHANH01', 'Tổng phanh xe tải', 12, 100000, 250000, 0.08],
      [2, 'TONGCON02', 'Tổng côn dưới', 5, 80000, '—', 0.1],
      [3, 'SP03', 'Phụ tùng 3', 7, 50000, 0, '8%'],
      [4, 'Tổng cộng', '', 24, 0, 0, 0],
    ];
    const res = parseTKByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Phải ưu tiên Đơn giá bán 1 (col F) thay vì Đơn giá chung (col E)
    expect(res.columns.find((c) => c.role === 'Đơn giá')?.colLetter).toBe('F');
    expect(res.rows).toHaveLength(3);
    expect(res.rows[0]).toEqual({ ma: 'TONGPHANH01', ten: 'Tổng phanh xe tải', sl: 12, gia: 250000, vat: 8 });
    expect(res.rows[1]).toEqual({ ma: 'TONGCON02', ten: 'Tổng côn dưới', sl: 5, gia: null, vat: 10 });
    expect(res.rows[2]).toEqual({ ma: 'SP03', ten: 'Phụ tùng 3', sl: 7, gia: null, vat: 8 });
  });

  it('skips filter/title rows containing "Mã hàng" and column-numbering rows when STT precedes Mã số', () => {
    const raw: unknown[][] = [
      ['Mã hàng', 'Tất cả'],
      [],
      ['STT', 'Mã số', 'Mặt hàng', 'Cuối kỳ', null],
      [null, null, null, 'Số lượng', 'Giá trị'],
      [1, 2, 3, 4, 5],
      [1, 'TONGPHANH01', 'Tổng phanh', 10, 500000],
    ];
    const res = parseTongHopByHeader(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.headerRow).toBe(3);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual({ ma: 'TONGPHANH01', ten: 'Tổng phanh', sl: 10 });
  });
});
