import { describe, expect, it } from 'vitest';
import { buildSoTonExportSheets } from '@/lib/ho-tro-xuat-hoa-don/ton-export';

describe('buildSoTonExportSheets', () => {
  it('builds both DoiChieu_MaThue and DoiChieu_MaThuc sheets with numeric values and status', () => {
    const soTon = [
      {
        ma_thue: 'LED-H4',
        ten_thue: 'Bóng LED H4',
        cap1: 'LEDH4',
        cap2: 'LED',
        ton_thue1: 100,
        ton_thuc1: 60,
        ton_thue2: 300,
        ton_thuc2: 250,
      },
      {
        ma_thue: 'CAM-01',
        ten_thue: 'Cảm biến',
        cap1: 'CAM01',
        cap2: '',
        ton_thue1: 10,
        ton_thuc1: 25,
        ton_thue2: null,
        ton_thuc2: null,
      },
      {
        ma_thue: 'MATCH-01',
        ten_thue: 'Hàng khớp',
        cap1: 'MATCH01',
        cap2: '',
        ton_thue1: 15,
        ton_thuc1: 15,
        ton_thue2: '—',
        ton_thuc2: '—',
      },
    ];
    const dmThuc = [
      { ma_thuc: 'ODOO-LED-H4', ten_thuc: 'LED H4 Odoo', cap1: 'ledh4', cap2: 'LED' },
      { ma_thuc: 'ODOO-CAM-01', ten_thuc: 'Cảm biến Odoo', cap1: 'CAM01', cap2: '' },
      { ma_thuc: 'ODOO-ONLY', ten_thuc: 'Chỉ có ở thực', cap1: 'ONLY1', cap2: 'LED' },
    ];
    const thucPerMa = { 'ODOO-ONLY': 42, 'ODOO-LED-H4': 60, 'ODOO-CAM-01': 25 };

    const { thueRows, thucRows } = buildSoTonExportSheets(soTon, dmThuc, thucPerMa);

    expect(thueRows).toHaveLength(3);
    expect(thueRows[0]['Thừa/Thiếu 1']).toBe(40);
    expect(thueRows[0]['Trạng thái']).toBe('Thừa thuế');
    expect(thueRows[0]['Thừa/Thiếu 2']).toBe(50);

    expect(thueRows[1]['Thừa/Thiếu 1']).toBe(-15);
    expect(thueRows[1]['Trạng thái']).toBe('Thiếu thuế');
    expect(thueRows[1]['Tồn thuế 2 (nhóm C2)']).toBe('');
    expect(thueRows[1]['Thừa/Thiếu 2']).toBe('');

    expect(thueRows[2]['Thừa/Thiếu 1']).toBe(0);
    expect(thueRows[2]['Trạng thái']).toBe('Khớp');

    expect(thucRows).toHaveLength(3);
    expect(thucRows[0]['Thừa/Thiếu 1']).toBe(40);
    expect(thucRows[1]['Thừa/Thiếu 1']).toBe(-15);
    // Unmatched dm_thuc still exports real Tồn thực 1 = 42 (not 0) and Cap 2 = LED
    expect(thucRows[2]['Tồn thuế 1 (nhóm C1)']).toBe(0);
    expect(thucRows[2]['Tồn thực 1 (nhóm C1)']).toBe(42);
    expect(thucRows[2]['Thừa/Thiếu 1']).toBe(-42);
    expect(thucRows[2]['Tồn thuế 2 (nhóm C2)']).toBe(300);
  });

  it('handles empty inputs cleanly', () => {
    const { thueRows, thucRows } = buildSoTonExportSheets([], []);
    expect(thueRows).toEqual([]);
    expect(thucRows).toEqual([]);
  });

  it('filters DoiChieu_MaThuc strictly to codes present in thucPerMa of the selected warehouse', () => {
    const dmThuc = [
      { ma_thuc: 'HCM-01', ten_thuc: 'Hàng SG', cap1: 'C1', cap2: '' },
      { ma_thuc: 'HN-ONLY', ten_thuc: 'Hàng chỉ có ở HN', cap1: 'C2', cap2: '' },
    ];
    const thucPerMa = { 'HCM-01': 12 };
    const { thucRows } = buildSoTonExportSheets([], dmThuc, thucPerMa);
    expect(thucRows).toHaveLength(1);
    expect(thucRows[0]['Mã thực']).toBe('HCM-01');
    expect(thucRows[0]['Tồn thực 1 (nhóm C1)']).toBe(12);
  });

  it('returns empty DoiChieu_MaThuc when warehouse has no ton_thuc_ngay (thucPerMa is empty)', () => {
    const dmThuc = [
      { ma_thuc: 'HN-ONLY', ten_thuc: 'Hàng chỉ có ở HN', cap1: 'C2', cap2: '' },
    ];
    const { thucRows } = buildSoTonExportSheets([], dmThuc, {});
    expect(thucRows).toEqual([]);
  });
});
