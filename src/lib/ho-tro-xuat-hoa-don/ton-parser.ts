export type ParsedThucRow = { ma: string; ten: string; sl: number };
export type ParsedThueRow = { ma: string; ten: string; sl: number; gia: number | null; vat: number | null };

export type DetectedColumnInfo = {
  role: string;
  colIndex: number;
  colLetter: string;
  headerText: string;
};

export type TonAnomaly = {
  ma: string;
  ten: string;
  sl: number;
};

export type TonParseResult<T> =
  | {
      ok: true;
      rows: T[];
      headerRow: number; // 1-based Excel row number
      columns: DetectedColumnInfo[];
      hasTenCol: boolean;
      hasGiaCol?: boolean;
      hasVatCol?: boolean;
      sampleRows: { ma: string; ten: string; sl: number }[];
      anomalies: TonAnomaly[];
      anomaliesTotal: number;
    }
  | {
      ok: false;
      error: string;
    };

export function normHeader(v: unknown): string {
  if (v == null) return '';
  return String(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function colLetter(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function parseExcelNum(raw: unknown): number {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const s = String(raw).replace(/^'/, '').replace(/[\s\u00A0]+/g, '').trim();
  if (!s || s === '-' || s === '—') return 0;

  // 1. Format Việt có nhóm nghìn dấu chấm: "514.000,00" hoặc "1.094" (chữ số đầu phải khác 0 để tránh "0.500" -> 500)
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(s)) {
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  // 2. Format Mỹ có nhóm nghìn dấu phẩy: "1,094.50" hoặc "1,094" (đặt trước nhánh thập phân dấu phẩy)
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) {
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  // 3. Thập phân dấu phẩy: "54,00" hoặc "0,5"
  if (/^-?\d+,\d+$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  // 4. Số thập phân dấu chấm chuẩn ("292.00", "0.500") hoặc số nguyên ("156")
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function isMoneyHeader(h: string): boolean {
  return (
    h.includes('gia tri') ||
    h.includes('tri gia') ||
    h.includes('thanh tien') ||
    h.includes('don gia') ||
    h.includes('gia ban') ||
    h.includes('vnd') ||
    /\btien\b/.test(h)
  );
}

function isSummaryOrNoiseCode(code: string): boolean {
  const n = normHeader(code);
  if (!n) return true;
  if (n === 'ma' || n === 'ma so' || n === 'ma hang' || n === 'stt' || n === '1') return true;
  if (n === 'life pro' || n === 'lifepro') return true;
  if (n === 'tong' || n.startsWith('tong ') || n.includes('tong cong') || n.includes('tong hop') || n.includes('cong nhom')) return true;
  return false;
}

function isColumnNumberingRow(row: unknown[], maCol: number): boolean {
  if (!row || !row.length) return false;
  const atMa = normHeader(row[maCol]);
  const atNext = maCol + 1 < row.length ? normHeader(row[maCol + 1]) : '';
  if (atMa === String(maCol + 1) && (atNext === String(maCol + 2) || atNext === '')) return true;
  // Đếm tối thiểu 3 ô liên tiếp có giá trị 1, 2, 3...
  let run = 0;
  let prev = 0;
  for (let c = 0; c < Math.min(row.length, 10); c++) {
    const t = normHeader(row[c]);
    if (/^\d+$/.test(t)) {
      const num = Number(t);
      if (run === 0 && num === 1) { run = 1; prev = 1; }
      else if (run > 0 && num === prev + 1) { run++; prev = num; }
      else { run = 0; prev = 0; }
      if (run >= 3) return true;
    }
  }
  return false;
}

function detectAnomalies(rows: { ma: string; ten: string; sl: number }[]): { anomalies: TonAnomaly[]; anomaliesTotal: number } {
  const bad: TonAnomaly[] = [];
  for (const r of rows) {
    const hasBigDecimal = Math.abs(r.sl - Math.round(r.sl)) > 1e-6 && Math.abs(r.sl) > 1000;
    const isHuge = Math.abs(r.sl) > 100_000;
    if (hasBigDecimal || isHuge) {
      bad.push({ ma: r.ma, ten: r.ten, sl: r.sl });
    }
  }
  bad.sort((a, b) => Math.abs(b.sl) - Math.abs(a.sl));
  return { anomalies: bad.slice(0, 10), anomaliesTotal: bad.length };
}

function listAvailableHeaders(headers: string[]): string {
  return headers
    .map((h, i) => (h ? `${colLetter(i)}="${h}"` : ''))
    .filter(Boolean)
    .slice(0, 15)
    .join(', ');
}

/**
 * Parse file Tồn thực (Odoo — TỔNG HỢP NHẬP - XUẤT - TỒN).
 * Hỗ trợ tiêu đề gộp 2 tầng (vd: dòng trên "Cuối kỳ", dòng dưới "Số lượng" | "Giá trị").
 * Ưu tiên cột "Cuối kỳ → Số lượng", fallback "Khả dụng" nếu file cắt bỏ phần Cuối kỳ.
 */
export function parseTongHopByHeader(raw: unknown[][]): TonParseResult<ParsedThucRow> {
  const scanLimit = Math.min(raw.length, 20);
  let headerRowIdx = -1;
  let subHeaderRowIdx = -1;
  let maCol = -1;
  let tenCol = -1;
  let slCol = -1;
  let rawDisplayHeaders: string[] = [];
  let lastCandidateHeaders: string[] = [];

  for (let r = 0; r < scanLimit; r++) {
    const topRow = (raw[r] ?? []) as unknown[];
    let candMa = -1;
    for (let c = 0; c < topRow.length; c++) {
      const h = normHeader(topRow[c]);
      if (h === 'ma so' || h === 'ma hang' || h === 'ma sp' || h === 'ma vat tu' || h === 'ma san pham' || h === 'ma') {
        candMa = c;
        break;
      }
    }
    if (candMa < 0) continue;

    const nextRow = (raw[r + 1] ?? []) as unknown[];
    const maxCols = Math.max(topRow.length, nextRow.length);
    const hasSubHeader = nextRow.some((cell) => {
      const h = normHeader(cell);
      return h === 'so luong' || h === 'gia tri' || h === 'sl';
    });

    const dispHeaders: string[] = [];
    const normCombined: string[] = [];
    const normParent: string[] = [];
    const normChild: string[] = [];

    let currentGroup = '';
    let currentGroupRaw = '';
    let groupSpan = 0;
    for (let c = 0; c < maxCols; c++) {
      const topRaw = topRow[c] != null ? String(topRow[c]).replace(/[\r\n]+/g, ' ').trim() : '';
      const topNorm = normHeader(topRaw);
      const childRaw = hasSubHeader && nextRow[c] != null ? String(nextRow[c]).replace(/[\r\n]+/g, ' ').trim() : '';
      const childNorm = normHeader(childRaw);

      if (topNorm) {
        currentGroup = topNorm;
        currentGroupRaw = topRaw;
        groupSpan = 1;
      } else if (hasSubHeader && childNorm && currentGroup && groupSpan < 2) {
        // Nhóm 2 cột chuẩn (Số lượng | Giá trị): chỉ kế thừa tối đa sang 1 cột kế tiếp
        groupSpan += 1;
      } else {
        currentGroup = '';
        currentGroupRaw = '';
        groupSpan = 0;
      }

      const effParentNorm = topNorm || (hasSubHeader && childNorm ? currentGroup : '');
      const effParentRaw = topRaw || (hasSubHeader && childRaw ? currentGroupRaw : '');

      normParent[c] = effParentNorm;
      normChild[c] = childNorm;
      normCombined[c] = [effParentNorm, childNorm].filter(Boolean).join(' ').trim();
      dispHeaders[c] =
        effParentRaw && childRaw && effParentRaw !== childRaw
          ? `${effParentRaw} → ${childRaw}`
          : effParentRaw || childRaw;
    }

    lastCandidateHeaders = dispHeaders;

    // Tìm cột SL tồn (ưu tiên 1: Cuối kỳ → Số lượng, 2: Khả dụng, 3: Số lượng đơn lẻ)
    let candSl = -1;
    for (let c = 0; c < maxCols; c++) {
      const p = normParent[c];
      const ch = normChild[c];
      const comb = normCombined[c];
      if (isMoneyHeader(comb) || isMoneyHeader(ch)) continue;
      if (
        (p.includes('cuoi ky') && (ch === 'so luong' || ch === 'sl' || ch === '')) ||
        comb === 'cuoi ky so luong' ||
        comb === 'so luong cuoi ky' ||
        comb === 'ton cuoi ky' ||
        comb === 'ton cuoi' ||
        comb === 'sl ton' ||
        comb === 'so luong ton'
      ) {
        candSl = c;
        break;
      }
    }
    if (candSl < 0) {
      for (let c = 0; c < maxCols; c++) {
        const comb = normCombined[c];
        if (isMoneyHeader(comb)) continue;
        if (comb === 'kha dung' || comb === 'sl kha dung' || comb === 'so luong kha dung' || comb === 'ton kha dung') {
          candSl = c;
          break;
        }
      }
    }
    if (candSl < 0) {
      const cands: number[] = [];
      for (let c = 0; c < maxCols; c++) {
        const p = normParent[c];
        const ch = normChild[c];
        const comb = normCombined[c];
        if (isMoneyHeader(comb) || isMoneyHeader(ch)) continue;
        if (p.includes('dau ky') || p.includes('nhap') || p.includes('xuat') || comb.includes('giu truoc')) continue;
        if (comb === 'so luong' || comb === 'sl') cands.push(c);
      }
      if (cands.length === 1) candSl = cands[0];
    }

    if (candSl < 0) continue; // Tiếp tục quét dòng khác (vd dòng trên chỉ là dòng bộ lọc chứa chữ "Mã hàng")

    // Tìm cột Tên (tùy chọn)
    let candTen = -1;
    for (let c = 0; c < maxCols; c++) {
      if (c === candMa || c === candSl) continue;
      const h = normCombined[c];
      if (
        h === 'mat hang' ||
        h === 'ten hang' ||
        h === 'ten san pham' ||
        h === 'ten vat tu' ||
        h === 'san pham' ||
        h === 'ten' ||
        h === 'dien giai'
      ) {
        candTen = c;
        break;
      }
    }

    headerRowIdx = r;
    subHeaderRowIdx = hasSubHeader ? r + 1 : -1;
    maCol = candMa;
    tenCol = candTen;
    slCol = candSl;
    rawDisplayHeaders = dispHeaders;
    break;
  }

  if (headerRowIdx < 0 || maCol < 0 || slCol < 0) {
    const hint = lastCandidateHeaders.length ? ` Các cột đang có: ${listAvailableHeaders(lastCandidateHeaders)}` : '';
    return {
      ok: false,
      error: `Không tìm thấy đủ cột Mã ("Mã số" / "Mã hàng") và cột "Cuối kỳ → Số lượng" (hoặc "Khả dụng") trong 20 dòng đầu file Tồn thực.${hint}`,
    };
  }

  let dataStart = (subHeaderRowIdx >= 0 ? subHeaderRowIdx : headerRowIdx) + 1;
  if (dataStart < raw.length && isColumnNumberingRow((raw[dataStart] ?? []) as unknown[], maCol)) {
    dataStart += 1;
  }

  const byMa = new Map<string, ParsedThucRow>();
  for (let r = dataStart; r < raw.length; r++) {
    const row = (raw[r] ?? []) as unknown[];
    if (!row || !row.length) continue;
    const ma = row[maCol] != null ? String(row[maCol]).replace(/^'/, '').trim() : '';
    if (!ma || isSummaryOrNoiseCode(ma)) continue;

    const ten = tenCol >= 0 && row[tenCol] != null ? String(row[tenCol]).replace(/^'/, '').trim() : '';
    const tenNorm = normHeader(ten);
    if (tenNorm === 'life pro' || tenNorm === 'tong cong' || tenNorm.startsWith('tong cong ')) continue;

    const slNum = parseExcelNum(row[slCol]);
    const key = ma.toUpperCase();
    const prev = byMa.get(key);
    if (prev) {
      prev.sl += slNum;
      if (ten && !prev.ten) prev.ten = ten;
    } else {
      byMa.set(key, { ma, ten, sl: slNum });
    }
  }

  const rows = [...byMa.values()];
  const columns: DetectedColumnInfo[] = [
    { role: 'Mã thực', colIndex: maCol, colLetter: colLetter(maCol), headerText: rawDisplayHeaders[maCol] || 'Mã số' },
    ...(tenCol >= 0
      ? [{ role: 'Tên hàng', colIndex: tenCol, colLetter: colLetter(tenCol), headerText: rawDisplayHeaders[tenCol] || 'Mặt hàng' }]
      : []),
    { role: 'SL tồn', colIndex: slCol, colLetter: colLetter(slCol), headerText: rawDisplayHeaders[slCol] || 'Cuối kỳ → Số lượng' },
  ];

  const { anomalies, anomaliesTotal } = detectAnomalies(rows);
  return {
    ok: true,
    rows,
    headerRow: headerRowIdx + 1,
    columns,
    hasTenCol: tenCol >= 0,
    sampleRows: rows.slice(0, 3),
    anomalies,
    anomaliesTotal,
  };
}

/**
 * Parse file Tồn thuế (MISA — DANH SÁCH HÀNG HÓA, DỊCH VỤ).
 * Dò theo tên cột tiêu đề: "Mã", "Tên" (tùy chọn!), "Số lượng tồn", "Đơn giá bán 1" (tùy chọn), "Thuế suất GTGT" (tùy chọn).
 */
export function parseTKByHeader(raw: unknown[][]): TonParseResult<ParsedThueRow> {
  const scanLimit = Math.min(raw.length, 15);
  let headerRowIdx = -1;
  let maCol = -1;
  let slCol = -1;

  for (let r = 0; r < scanLimit; r++) {
    const row = (raw[r] ?? []) as unknown[];
    let foundMa = -1;
    let foundSl = -1;
    for (let c = 0; c < row.length; c++) {
      const h = normHeader(row[c]);
      if (foundMa < 0 && (h === 'ma' || h === 'ma hang' || h === 'ma vat tu' || h === 'ma vthh' || h === 'ma so' || h === 'ma sp')) {
        foundMa = c;
      }
      if (
        foundSl < 0 &&
        !isMoneyHeader(h) &&
        (h === 'so luong ton' || h === 'sl ton' || h === 'so luong' || h === 'ton cuoi' || h === 'ton cuoi ky' || h === 'sl')
      ) {
        foundSl = c;
      }
    }
    if (foundMa >= 0 && foundSl >= 0) {
      headerRowIdx = r;
      maCol = foundMa;
      slCol = foundSl;
      break;
    }
  }

  if (headerRowIdx < 0 || maCol < 0 || slCol < 0) {
    let hint = '';
    for (let r = 0; r < scanLimit; r++) {
      const row = (raw[r] ?? []) as unknown[];
      const disp = row.map((cell) => (cell != null ? String(cell).replace(/[\r\n]+/g, ' ').trim() : ''));
      if (disp.some((d) => normHeader(d) === 'ma' || normHeader(d) === 'ma hang')) {
        hint = ` Các cột đang có: ${listAvailableHeaders(disp)}`;
        break;
      }
    }
    return {
      ok: false,
      error: `Không tìm thấy đủ cột "Mã" và "Số lượng tồn" trong 15 dòng đầu file Tồn thuế.${hint}`,
    };
  }

  const headerRow = (raw[headerRowIdx] ?? []) as unknown[];
  const rawDisplayHeaders = headerRow.map((cell) => (cell != null ? String(cell).replace(/[\r\n]+/g, ' ').trim() : ''));
  const normHeaders = rawDisplayHeaders.map((h) => normHeader(h));

  let tenCol = -1;
  let giaCol = -1;
  let vatCol = -1;

  // Lượt 1: ưu tiên tên cột cụ thể (Tên, Đơn giá bán 1 / Giá chưa VAT, Thuế suất GTGT)
  for (let c = 0; c < normHeaders.length; c++) {
    if (c === maCol || c === slCol) continue;
    const h = normHeaders[c];
    if (!h) continue;

    if (
      tenCol < 0 &&
      (h === 'ten' || h === 'ten hang' || h === 'ten vat tu' || h === 'ten vthh' || h === 'mat hang' || h === 'dien giai')
    ) {
      tenCol = c;
      continue;
    }

    if (
      giaCol < 0 &&
      !h.includes('bg vat') &&
      !h.includes('da vat') &&
      !h.includes('thanh tien') &&
      !h.includes('gia tri') &&
      (h === 'don gia ban 1' || h === 'gia chua vat' || h === 'gia ban 1')
    ) {
      giaCol = c;
      continue;
    }

    if (
      vatCol < 0 &&
      !h.includes('gb bg vat') &&
      !h.includes('gia ban') &&
      (h === 'thue suat gtgt' || h === 'thue suat' || h === 'vat' || h === 'thue gtgt')
    ) {
      vatCol = c;
    }
  }

  // Lượt 2: fallback cho Đơn giá chung nếu không có "Đơn giá bán 1"
  if (giaCol < 0) {
    for (let c = 0; c < normHeaders.length; c++) {
      if (c === maCol || c === slCol || c === tenCol || c === vatCol) continue;
      const h = normHeaders[c];
      if (
        !h.includes('bg vat') &&
        !h.includes('da vat') &&
        !h.includes('thanh tien') &&
        !h.includes('gia tri') &&
        (h === 'don gia ban' || h === 'don gia' || h === 'gia ban')
      ) {
        giaCol = c;
        break;
      }
    }
  }

  let dataStart = headerRowIdx + 1;
  if (dataStart < raw.length && isColumnNumberingRow((raw[dataStart] ?? []) as unknown[], maCol)) {
    dataStart += 1;
  }

  const byMa = new Map<string, ParsedThueRow>();
  for (let r = dataStart; r < raw.length; r++) {
    const row = (raw[r] ?? []) as unknown[];
    if (!row || !row.length) continue;
    const ma = row[maCol] != null ? String(row[maCol]).replace(/^'/, '').trim() : '';
    if (!ma || isSummaryOrNoiseCode(ma)) continue;

    const ten = tenCol >= 0 && row[tenCol] != null ? String(row[tenCol]).replace(/^'/, '').trim() : '';
    const tenNorm = normHeader(ten);
    if (tenNorm === 'tong cong' || tenNorm.startsWith('tong cong ')) continue;

    const slNum = parseExcelNum(row[slCol]);

    let giaNum: number | null = null;
    if (giaCol >= 0 && row[giaCol] != null) {
      const giaStr = String(row[giaCol]).trim();
      if (giaStr !== '' && giaStr !== '-' && giaStr !== '—') {
        const parsedGia = Math.round(parseExcelNum(row[giaCol]));
        if (parsedGia > 0) giaNum = parsedGia;
      }
    }

    let vatNorm: number | null = null;
    if (vatCol >= 0 && row[vatCol] != null) {
      const rawVatCell = row[vatCol];
      const vatStr = String(rawVatCell).replace(/^'/, '').replace(/%/g, '').trim();
      if (vatStr !== '' && vatStr !== '-' && vatStr !== '—') {
        const vNum = typeof rawVatCell === 'number' ? rawVatCell : parseExcelNum(vatStr);
        // Xử lý ô Excel định dạng Percentage: 0.08 -> 8, 0.1 -> 10, 0.05 -> 5
        const scaled = vNum > 0 && vNum < 1 ? Math.round(vNum * 100) : Math.round(vNum);
        if ([0, 5, 8, 10].includes(scaled)) vatNorm = scaled;
      }
    }

    const key = ma.toUpperCase();
    const prev = byMa.get(key);
    if (prev) {
      prev.sl += slNum;
      if (ten) prev.ten = ten;
      if (giaNum != null && giaNum > 0) prev.gia = giaNum;
      if (vatNorm != null) prev.vat = vatNorm;
    } else {
      byMa.set(key, { ma, ten, sl: slNum, gia: giaNum, vat: vatNorm });
    }
  }

  const rows = [...byMa.values()];
  const columns: DetectedColumnInfo[] = [
    { role: 'Mã thuế', colIndex: maCol, colLetter: colLetter(maCol), headerText: rawDisplayHeaders[maCol] || 'Mã' },
    ...(tenCol >= 0
      ? [{ role: 'Tên hàng', colIndex: tenCol, colLetter: colLetter(tenCol), headerText: rawDisplayHeaders[tenCol] || 'Tên' }]
      : []),
    { role: 'SL tồn', colIndex: slCol, colLetter: colLetter(slCol), headerText: rawDisplayHeaders[slCol] || 'Số lượng tồn' },
    ...(giaCol >= 0
      ? [{ role: 'Đơn giá', colIndex: giaCol, colLetter: colLetter(giaCol), headerText: rawDisplayHeaders[giaCol] || 'Đơn giá' }]
      : []),
    ...(vatCol >= 0
      ? [{ role: 'VAT%', colIndex: vatCol, colLetter: colLetter(vatCol), headerText: rawDisplayHeaders[vatCol] || 'VAT%' }]
      : []),
  ];

  const { anomalies, anomaliesTotal } = detectAnomalies(rows);
  return {
    ok: true,
    rows,
    headerRow: headerRowIdx + 1,
    columns,
    hasTenCol: tenCol >= 0,
    hasGiaCol: giaCol >= 0,
    hasVatCol: vatCol >= 0,
    sampleRows: rows.slice(0, 3),
    anomalies,
    anomaliesTotal,
  };
}
