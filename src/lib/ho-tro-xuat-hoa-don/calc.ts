export function fmtDot(n: number | string | null | undefined): string {
  if (n == null || n === '') return '';
  const num = typeof n === 'string' ? parseDot(n) : Number(n);
  if (isNaN(num)) return '';
  const rounded = Math.round(num);
  const neg = rounded < 0 ? '-' : '';
  return neg + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export function parseDot(s: string | number | null | undefined): number {
  if (s == null) return 0;
  if (typeof s === 'number') return isNaN(s) ? 0 : Math.round(s);
  let str = String(s).trim();
  if (!str) return 0;
  // Chuỗi từ DB có thể là "1435185.19" hoặc "-120.5" (1-2 số thập phân — tránh nhầm 3 số như "12.500" là dấu phân tách nghìn)
  if (/^-?\d+\.\d{1,2}$/.test(str)) {
    const n = Number(str);
    return isNaN(n) ? 0 : Math.round(n);
  }
  str = str.replace(/\./g, '').replace(/,/g, '').trim();
  const n = Number(str);
  return isNaN(n) ? 0 : Math.round(n);
}
export function fmtVND(n: number): string {
  return Number(n || 0).toLocaleString('vi-VN');
}

/** Tinh so ton 4 cot tu 2 bang ton theo ngay (client fallback khi chua co RPC) */
export type TonRow = { cap1: string; cap2: string; ten: string; thue1: number; thuc1: number; thue2: number | string; thuc2: number | string; thua: number };

/** Goi y: chia SL de gan dich nhat (hill climb), chi dong chua chot */
export function tuneSL(
  need: number,
  inv: { sl: string; giaDa: string; lk: { sl: boolean } }[],
  idxs: number[],
): void {
  let guard = 40;
  let tong = inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
  while (guard-- > 0) {
    let bestIdx = -1;
    let bestDelta = 0;
    let bestAbs = Math.abs(tong - need);
    for (const i of idxs) {
      const giaDa = parseDot(inv[i].giaDa) || 1;
      const curSL = parseDot(inv[i].sl) || 1;
      const upTong = tong + giaDa;
      if (Math.abs(upTong - need) < bestAbs) { bestAbs = Math.abs(upTong - need); bestIdx = i; bestDelta = 1; }
      if (curSL > 1) {
        const downTong = tong - giaDa;
        if (Math.abs(downTong - need) < bestAbs) { bestAbs = Math.abs(downTong - need); bestIdx = i; bestDelta = -1; }
      }
    }
    if (bestIdx >= 0) {
      inv[bestIdx].sl = String(parseDot(inv[bestIdx].sl) + bestDelta);
      tong = inv.reduce((s, r) => s + (parseDot(r.sl) || 0) * (parseDot(r.giaDa) || 0), 0);
    } else break;
  }
}

export function calcGiaDa(giaChua: number, vat: number): number {
  return Math.round(giaChua * (1 + vat / 100));
}
export function calcGiaChua(giaDa: number, vat: number): number {
  return Math.round(giaDa / (1 + vat / 100));
}
