import { describe, expect, it } from 'vitest';
import { formatDateTyping, isoToVn, parseSmartDate, vnToIso } from '../dateParse';

describe('dateParse — Odoo-style smart date completion', () => {
  // Cố định ngày tham chiếu: 25/12/2026
  const ref = new Date(2026, 11, 25);

  it('tự điền tháng & năm hiện tại khi chỉ nhập ngày (1 hoặc 2 chữ số)', () => {
    expect(parseSmartDate('5', ref)).toBe('2026-12-05');
    expect(parseSmartDate('15', ref)).toBe('2026-12-15');
    expect(parseSmartDate('05/', ref)).toBe('2026-12-05');
    expect(parseSmartDate('15/', ref)).toBe('2026-12-15');
  });

  it('tự điền năm hiện tại khi nhập ngày + tháng (có hoặc không có dấu phân tách)', () => {
    expect(parseSmartDate('5/11', ref)).toBe('2026-11-05');
    expect(parseSmartDate('15/11', ref)).toBe('2026-11-15');
    expect(parseSmartDate('15-11', ref)).toBe('2026-11-15');
    expect(parseSmartDate('15.3', ref)).toBe('2026-03-15');
    expect(parseSmartDate('1511', ref)).toBe('2026-11-15');
    expect(parseSmartDate('151', ref)).toBe('2026-01-15');
    expect(parseSmartDate('05/03/', ref)).toBe('2026-03-05');
    expect(parseSmartDate('15/11/', ref)).toBe('2026-11-15');
  });

  it('hỗ trợ năm 2 chữ số (20xx), năm 4 chữ số đầy đủ và dán ISO yyyy-mm-dd', () => {
    expect(parseSmartDate('15/11/26', ref)).toBe('2026-11-15');
    expect(parseSmartDate('5/3/25', ref)).toBe('2025-03-05');
    expect(parseSmartDate('1/1/00', ref)).toBe('2000-01-01');
    expect(parseSmartDate('31/12/99', ref)).toBe('2099-12-31');
    expect(parseSmartDate('151126', ref)).toBe('2026-11-15');
    expect(parseSmartDate('15/11/2026', ref)).toBe('2026-11-15');
    expect(parseSmartDate('15112026', ref)).toBe('2026-11-15');
    expect(parseSmartDate('2026-12-25', ref)).toBe('2026-12-25');
    expect(parseSmartDate('2026/3/5', ref)).toBe('2026-03-05');
    expect(parseSmartDate('2026-12-25T10:30:00Z', ref)).toBe('2026-12-25');
    expect(parseSmartDate('2026-12-25 10:30:00', ref)).toBe('2026-12-25');
    expect(parseSmartDate('29/02/2000', ref)).toBe('2000-02-29'); // năm chia hết 400 nhuận
  });

  it('từ chối ngày không tồn tại, năm thiếu chữ số, dấu phân tách lặp hoặc chuỗi rác', () => {
    expect(parseSmartDate('', ref)).toBeNull();
    expect(parseSmartDate('   ', ref)).toBeNull();
    expect(parseSmartDate('31/02', ref)).toBeNull();
    expect(parseSmartDate('29/02/2025', ref)).toBeNull(); // 2025 không nhuận
    expect(parseSmartDate('29/02/2024', ref)).toBe('2024-02-29'); // 2024 nhuận
    expect(parseSmartDate('31/04', ref)).toBeNull();
    expect(parseSmartDate('99', ref)).toBeNull();
    expect(parseSmartDate('0', ref)).toBeNull();
    expect(parseSmartDate('15/13', ref)).toBeNull();
    expect(parseSmartDate('15/11/202', ref)).toBeNull(); // năm 3 chữ số
    expect(parseSmartDate('15/11/1899', ref)).toBeNull(); // năm < 1900
    expect(parseSmartDate('15112', ref)).toBeNull(); // 5 chữ số
    expect(parseSmartDate('1511202', ref)).toBeNull(); // 7 chữ số
    expect(parseSmartDate('15//11', ref)).toBeNull(); // dấu / lặp
    expect(parseSmartDate('00/00/0000', ref)).toBeNull();
    expect(parseSmartDate('29/02/1900', ref)).toBeNull(); // thế kỷ không nhuận
    expect(parseSmartDate('15/11/3000', ref)).toBeNull(); // năm > 2999
    expect(parseSmartDate('abc', ref)).toBeNull();
  });

  it('formatDateTyping giữ nguyên cấu trúc khi gõ dấu /, gõ dư số, xóa Backspace và dán ISO/timestamp', () => {
    expect(formatDateTyping('5/')).toBe('05/');
    expect(formatDateTyping('15/')).toBe('15/');
    expect(formatDateTyping('05/3/')).toBe('05/03/');
    expect(formatDateTyping('15/11/')).toBe('15/11/');
    expect(formatDateTyping('5/11')).toBe('5/11');
    expect(formatDateTyping('5/11/20260')).toBe('5/11/2026');
    expect(formatDateTyping('15/11/20269')).toBe('15/11/2026');
    expect(formatDateTyping('5/111')).toBe('5/11/1');
    expect(formatDateTyping('05/032')).toBe('05/03/2');
    expect(formatDateTyping('2026-12-25')).toBe('25/12/2026');
    expect(formatDateTyping(' 2026-12-25 ')).toBe('25/12/2026');
    expect(formatDateTyping('2026-12-25T10:30:00Z')).toBe('25/12/2026');
    expect(formatDateTyping('2026-12-25 10:30:00')).toBe('25/12/2026');
    expect(formatDateTyping('05')).toBe('05');
    expect(formatDateTyping('05/03')).toBe('05/03');
    expect(formatDateTyping('/')).toBe('');
    expect(formatDateTyping('1511')).toBe('15/11');
    expect(formatDateTyping('15112026')).toBe('15/11/2026');
  });

  it('isoToVn và vnToIso giữ nguyên hành vi chuẩn', () => {
    expect(isoToVn('2026-12-25')).toBe('25/12/2026');
    expect(isoToVn('')).toBe('');
    expect(vnToIso('25/12/2026')).toBe('2026-12-25');
    expect(vnToIso('31/02/2026')).toBeNull();
  });
});
