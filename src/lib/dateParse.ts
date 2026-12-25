/**
 * Hàm thuần xử lý ngày dd/mm/yyyy ↔ yyyy-mm-dd và tự động hoàn thiện kiểu Odoo
 * khi người dùng chỉ nhập ngày (vd: "15") hoặc ngày/tháng (vd: "15/11", "5/3", "1511")
 * hoặc năm 2 số (vd: "15/11/26", "151126"), hoặc dán chuỗi ISO (vd: "2026-12-25").
 */

export function isoToVn(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? '').trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function buildValidIso(day: number, mon: number, year: number): string | null {
  if (!Number.isInteger(day) || !Number.isInteger(mon) || !Number.isInteger(year)) return null;
  if (mon < 1 || mon > 12 || day < 1 || year < 1900 || year > 2999) return null;
  if (day > new Date(year, mon, 0).getDate()) return null;
  return `${String(year).padStart(4, '0')}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function vnToIso(vn: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(vn.trim());
  if (!m) return null;
  return buildValidIso(Number(m[1]), Number(m[2]), Number(m[3]));
}

/**
 * Định dạng chuỗi đang gõ:
 * - Hỗ trợ dán trực tiếp chuỗi ISO (vd "2026-12-25" -> "25/12/2026").
 * - Giữ dấu / khi người dùng chủ động gõ separator ("5/" -> "05/", "15/" -> "15/", "05/3/" -> "05/03/").
 * - Kẹp từng đoạn dd/mm/yyyy khi đã có dấu / (không xóa / để gom lại gây xáo số khi gõ dư).
 * - Nếu gõ toàn số thì tự chèn / theo dd/mm/yyyy (tối đa 8 chữ số).
 */
export function formatDateTyping(raw: string): string {
  const trimmed = raw.trim();
  const isoPaste = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(trimmed);
  if (isoPaste) {
    const valid = buildValidIso(Number(isoPaste[3]), Number(isoPaste[2]), Number(isoPaste[1]));
    if (valid) return isoToVn(valid);
  }

  const cleaned = raw.replace(/[^\d/\-.]/g, '').replace(/[-.]/g, '/').replace(/\/{2,}/g, '/');

  if (cleaned.includes('/')) {
    const segs = cleaned.split('/');
    // "5/" -> "05/", "15/" -> "15/"
    if (segs.length === 2 && segs[1] === '') {
      const d = segs[0].slice(0, 2);
      if (!d) return '';
      return `${d.length === 1 ? '0' + d : d}/`;
    }
    // "05/3/" hoặc "5/3/" -> "05/03/"
    if (segs.length === 3 && segs[2] === '') {
      const d = segs[0].slice(0, 2);
      const m = segs[1].slice(0, 2);
      if (!d) return '';
      return `${d.padStart(2, '0')}/${m.length === 1 ? '0' + m : m}/`;
    }
    // Đang gõ dd/mm... (chưa có dấu / thứ 2)
    if (segs.length === 2) {
      const d = segs[0].slice(0, 2);
      if (segs[1].length <= 2) return `${d}/${segs[1]}`;
      // Gõ tiếp số thứ 3 sau tháng (vd "05/032" -> "05/03/2", "5/111" -> "5/11/1")
      return `${d}/${segs[1].slice(0, 2)}/${segs[1].slice(2, 6)}`;
    }
    // Đã có 3 phần dd/mm/yyyy -> kẹp độ dài từng phần, không xáo số khi gõ dư
    const d = segs[0].slice(0, 2);
    const m = segs[1].slice(0, 2);
    const y = segs[2].slice(0, 4);
    return `${d}/${m}/${y}`;
  }

  const digits = cleaned.replace(/\D+/g, '').slice(0, 8);
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/**
 * Phân tích thông minh kiểu Odoo khi blur / Tab / Enter:
 * - "5" hoặc "15"            -> ngày + tháng/năm hiện tại
 * - "5/11", "15-11", "1511"  -> ngày/tháng + năm hiện tại
 * - "15/11/26", "151126"     -> ngày/tháng + 20xx
 * - "15/11/2026", "15112026" -> đầy đủ
 * - "2026-12-25"             -> chuẩn ISO
 * Trả null nếu rỗng hoặc ngày không hợp lệ (vd "31/02", "99", "15/11/202", "15//11").
 */
export function parseSmartDate(raw: string, refDate: Date = new Date()): string | null {
  const s = raw.trim();
  if (!s) return null;

  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (isoMatch) {
    return buildValidIso(Number(isoMatch[3]), Number(isoMatch[2]), Number(isoMatch[1]));
  }

  const curMon = refDate.getMonth() + 1;
  const curYear = refDate.getFullYear();

  if (/[/\-.]/.test(s)) {
    const stripped = s.replace(/[/\-.]$/, '');
    if (!stripped) return null;
    const parts = stripped.split(/[/\-.]/);
    if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return null;

    if (parts.length === 1) {
      if (parts[0].length > 2) return null;
      return buildValidIso(Number(parts[0]), curMon, curYear);
    }
    if (parts.length === 2) {
      if (parts[0].length > 2 || parts[1].length > 2) return null;
      return buildValidIso(Number(parts[0]), Number(parts[1]), curYear);
    }
    // parts.length === 3
    if (parts[0].length > 2 || parts[1].length > 2) return null;
    const yStr = parts[2];
    let year: number;
    if (yStr.length === 2) year = 2000 + Number(yStr);
    else if (yStr.length === 4) year = Number(yStr);
    else return null;
    return buildValidIso(Number(parts[0]), Number(parts[1]), year);
  }

  // Không có dấu phân tách — chỉ chấp nhận chuỗi toàn chữ số
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 1 || s.length === 2) {
    return buildValidIso(Number(s), curMon, curYear);
  }
  if (s.length === 3) {
    return buildValidIso(Number(s.slice(0, 2)), Number(s.slice(2, 3)), curYear);
  }
  if (s.length === 4) {
    return buildValidIso(Number(s.slice(0, 2)), Number(s.slice(2, 4)), curYear);
  }
  if (s.length === 6) {
    return buildValidIso(Number(s.slice(0, 2)), Number(s.slice(2, 4)), 2000 + Number(s.slice(4, 6)));
  }
  if (s.length === 8) {
    return buildValidIso(Number(s.slice(0, 2)), Number(s.slice(2, 4)), Number(s.slice(4, 8)));
  }
  return null;
}
