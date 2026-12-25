export type ExportSoTonRow = {
  ma_thue: string;
  ten_thue: string;
  cap1: string;
  cap2: string;
  ton_thue1: number;
  ton_thuc1: number;
  ton_thue2: number | string | null;
  ton_thuc2: number | string | null;
  thua?: number;
};

export type ExportDmThucRow = {
  ma_thuc: string;
  ten_thuc: string;
  cap1: string;
  cap2: string;
};

export const THUE_EXPORT_HEADERS = [
  'Mã thuế', 'Tên thuế', 'Mã Tham Chiếu 1', 'Mã Tham Chiếu 2',
  'Tồn thuế 1 (nhóm C1)', 'Tồn thực 1 (nhóm C1)', 'Thừa/Thiếu 1', 'Trạng thái',
  'Tồn thuế 2 (nhóm C2)', 'Tồn thực 2 (nhóm C2)', 'Thừa/Thiếu 2',
];

export const THUC_EXPORT_HEADERS = [
  'Mã thực', 'Tên thực', 'Mã Tham Chiếu 1', 'Mã Tham Chiếu 2',
  'Tồn thuế 1 (nhóm C1)', 'Tồn thực 1 (nhóm C1)', 'Thừa/Thiếu 1', 'Trạng thái',
  'Tồn thuế 2 (nhóm C2)', 'Tồn thực 2 (nhóm C2)', 'Thừa/Thiếu 2',
];

function toNumOrEmpty(v: number | string | null | undefined): number | '' {
  if (v === null || v === undefined || v === '' || v === '—') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n : '';
}

function trangThaiThua(thua: number): string {
  if (thua > 0) return 'Thừa thuế';
  if (thua < 0) return 'Thiếu thuế';
  return 'Khớp';
}

export function buildSoTonExportSheets(
  soTon: ExportSoTonRow[],
  dmThuc: ExportDmThucRow[],
  thucPerMa: Record<string, number> = {},
) {
  const thueRows = soTon.map((r) => {
    const t1 = Number(r.ton_thue1 ?? 0);
    const r1 = Number(r.ton_thuc1 ?? 0);
    const th1 = t1 - r1;
    const hasC2 = Boolean(String(r.cap2 ?? '').trim());
    const t2 = hasC2 ? toNumOrEmpty(r.ton_thue2) : '';
    const r2 = hasC2 ? toNumOrEmpty(r.ton_thuc2) : '';
    const th2 = typeof t2 === 'number' && typeof r2 === 'number' ? t2 - r2 : '';
    return {
      'Mã thuế': r.ma_thue,
      'Tên thuế': r.ten_thue,
      'Mã Tham Chiếu 1': r.cap1 || '',
      'Mã Tham Chiếu 2': r.cap2 || '',
      'Tồn thuế 1 (nhóm C1)': t1,
      'Tồn thực 1 (nhóm C1)': r1,
      'Thừa/Thiếu 1': th1,
      'Trạng thái': trangThaiThua(th1),
      'Tồn thuế 2 (nhóm C2)': t2,
      'Tồn thực 2 (nhóm C2)': r2,
      'Thừa/Thiếu 2': th2,
    };
  });

  const byCap1 = new Map<string, ExportSoTonRow>();
  const byCap2 = new Map<string, ExportSoTonRow>();
  for (const s of soTon) {
    const k1 = String(s.cap1 ?? '').trim().toUpperCase();
    if (k1 && !byCap1.has(k1)) byCap1.set(k1, s);
    const k2 = String(s.cap2 ?? '').trim().toUpperCase();
    if (k2 && !byCap2.has(k2)) byCap2.set(k2, s);
  }

  // Luôn lọc chặt theo đúng các mã thực có trong thucPerMa của kho đang chọn (rỗng -> 0 dòng, không bung toàn bộ danh mục)
  const scopedDmThuc = dmThuc.filter((d) => Object.prototype.hasOwnProperty.call(thucPerMa, d.ma_thuc));

  // Cộng tồn thực theo cap1/cap2 trực tiếp từ thucPerMa (đã lọc theo đúng kho)
  const thucCap1Direct = new Map<string, number>();
  const thucCap2Direct = new Map<string, number>();
  for (const d of scopedDmThuc) {
    const sl = Number(thucPerMa[d.ma_thuc] ?? 0);
    const k1 = String(d.cap1 ?? '').trim().toUpperCase();
    const k2 = String(d.cap2 ?? '').trim().toUpperCase();
    if (k1) thucCap1Direct.set(k1, (thucCap1Direct.get(k1) ?? 0) + sl);
    if (k2) thucCap2Direct.set(k2, (thucCap2Direct.get(k2) ?? 0) + sl);
  }

  const thucRows = scopedDmThuc.map((d) => {
    const c1Key = String(d.cap1 ?? '').trim().toUpperCase();
    const c2Key = String(d.cap2 ?? '').trim().toUpperCase();
    const s1 = c1Key ? byCap1.get(c1Key) : undefined;
    const s2 = c2Key ? byCap2.get(c2Key) : undefined;

    const t1 = Number(s1?.ton_thue1 ?? 0);
    const r1 = s1
      ? Number(s1.ton_thuc1 ?? 0)
      : c1Key
        ? (thucCap1Direct.get(c1Key) ?? 0)
        : Number(thucPerMa[d.ma_thuc] ?? 0);
    const th1 = t1 - r1;

    const hasC2 = Boolean(c2Key);
    const t2: number | '' = hasC2 ? toNumOrEmpty(s2?.ton_thue2 ?? 0) : '';
    const r2: number | '' = hasC2 ? (s2 ? toNumOrEmpty(s2.ton_thuc2) : (thucCap2Direct.get(c2Key) ?? 0)) : '';
    const th2: number | '' = typeof t2 === 'number' && typeof r2 === 'number' ? t2 - r2 : '';

    return {
      'Mã thực': d.ma_thuc,
      'Tên thực': d.ten_thuc,
      'Mã Tham Chiếu 1': d.cap1 || '',
      'Mã Tham Chiếu 2': d.cap2 || '',
      'Tồn thuế 1 (nhóm C1)': t1,
      'Tồn thực 1 (nhóm C1)': r1,
      'Thừa/Thiếu 1': th1,
      'Trạng thái': trangThaiThua(th1),
      'Tồn thuế 2 (nhóm C2)': t2,
      'Tồn thực 2 (nhóm C2)': r2,
      'Thừa/Thiếu 2': th2,
    };
  });

  return { thueRows, thucRows };
}
