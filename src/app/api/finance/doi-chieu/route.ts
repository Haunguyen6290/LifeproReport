import { NextRequest, NextResponse } from 'next/server';
import { fetchAllPaged, requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

type Row = { ngay: string; so_ct: string; dien_giai: string; tk_doi_ung: string; so_no: number; so_co: number };
type Item = { ngay: string; so_ct: string; dien_giai: string; tien: number };
type VoucherItem = { ngay: string; so_ct: string; so_dong: number; tien: number };

export async function GET(req: NextRequest) {
  const auth = await requireActivePerm(req, ['xem_tai_chinh', 'quan_ly_cai_dat']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });

  const ma = req.nextUrl.searchParams.get('ma_kh') ?? '';
  const tu = req.nextUrl.searchParams.get('tu') ?? '';
  const den = req.nextUrl.searchParams.get('den') ?? '';
  if (!ma || !/^\d{4}-\d{2}-\d{2}$/.test(tu) || !/^\d{4}-\d{2}-\d{2}$/.test(den)) {
    return NextResponse.json({ error: 'Thiếu tham số hoặc định dạng sai' }, { status: 400 });
  }

  const db = createAdminClient();

  // 1) Nợ gốc + DEBT_BASE_DATE (không hardcode '2026-01-01')
  const [{ data: cb }, { data: baseSetting }] = await Promise.all([
    db.from('customer_base_balance').select('du_no,ngay_moc').eq('ma_kh', ma).maybeSingle(),
    db.from('settings').select('value').eq('key', 'DEBT_BASE_DATE').maybeSingle(),
  ]);
  const dauKy = Number(cb?.du_no ?? 0);
  const moc = cb?.ngay_moc ?? (baseSetting as { value?: string } | null)?.value ?? '2026-01-01';

  // 2) Phân trang đầy đủ tránh cắt cụt 1.000 dòng của PostgREST
  const [truocRes, rowsRes] = await Promise.all([
    fetchAllPaged<{ so_no: number; so_co: number }>((from, to) =>
      db.from('receivable_rows').select('so_no,so_co').eq('ma_kh', ma).gte('ngay', moc).lt('ngay', tu).order('id').range(from, to),
    ),
    fetchAllPaged<any>((from, to) =>
      db.from('receivable_rows').select('ngay,so_ct,dien_giai,tk_doi_ung,so_no,so_co').eq('ma_kh', ma).gte('ngay', tu).lte('ngay', den).order('ngay').order('id').range(from, to),
    ),
  ]);
  if (truocRes.error) return NextResponse.json({ error: truocRes.error.message }, { status: 500 });
  if (rowsRes.error) return NextResponse.json({ error: rowsRes.error.message }, { status: 500 });
  const phatSinhTruoc = truocRes.data.reduce((s, r) => s + Number(r.so_no || 0) - Number(r.so_co || 0), 0);
  const dauKyBaoCao = dauKy + phatSinhTruoc;
  const rows = rowsRes.data;

  const all: Row[] = [];
  for (const r of rows as any[]) {
    const row: Row = { ngay: r.ngay, so_ct: r.so_ct ?? '', dien_giai: r.dien_giai ?? '', tk_doi_ung: r.tk_doi_ung ?? '', so_no: Number(r.so_no ?? 0), so_co: Number(r.so_co ?? 0) };
    all.push(row);
  }

  // Bước 1: Tìm các cặp điều chỉnh (cùng ngày, số tiền đối xứng Nợ/Có) và đánh dấu
  const dieuChinh: Item[] = [];
  const used = new Set<number>();
  for (let i = 0; i < all.length; i++) {
    if (used.has(i)) continue;
    const a = all[i];
    for (let j = i + 1; j < all.length; j++) {
      if (used.has(j)) continue;
      const b = all[j];
      if (a.ngay === b.ngay && Math.abs(a.so_no - b.so_co) < 1 && Math.abs(a.so_co - b.so_no) < 1 && (a.so_no > 0 || a.so_co > 0)) {
        const tien = Math.max(a.so_no, a.so_co, b.so_no, b.so_co);
        const ctA = a.so_ct || '';
        const ctB = b.so_ct || '';
        const dg = ctA && ctB && ctA !== ctB ? `Điều chỉnh ${ctA} ↔ ${ctB}` : (a.dien_giai || b.dien_giai || 'Điều chỉnh sổ');
        dieuChinh.push({ ngay: a.ngay, so_ct: ctA || ctB, dien_giai: dg, tien });
        used.add(i); used.add(j);
        break;
      }
    }
  }

  // Bước 2: Phân loại các dòng CHƯA được ghép cặp điều chỉnh
  const muaMap = new Map<string, VoucherItem>();
  const traHangMap = new Map<string, VoucherItem>();
  const traTien: Item[] = [];
  const khauTru: Item[] = [];

  for (let i = 0; i < all.length; i++) {
    if (used.has(i)) continue; // Bỏ qua dòng đã ghép cặp điều chỉnh
    const row = all[i];
    const tk = (row.tk_doi_ung ?? '').trim();

    if (/^511/.test(tk) && row.so_no > 0) {
      const k = row.so_ct || `__no_ct_${row.ngay}_${row.so_no}`;
      const cur = muaMap.get(k);
      if (cur) { cur.tien += row.so_no; cur.so_dong += 1; if (row.ngay < cur.ngay) cur.ngay = row.ngay; }
      else muaMap.set(k, { ngay: row.ngay, so_ct: row.so_ct, so_dong: 1, tien: row.so_no });
    } else if (/^521/.test(tk) && row.so_co > 0) {
      const k = row.so_ct || `__no_ct_${row.ngay}_${row.so_co}`;
      const cur = traHangMap.get(k);
      if (cur) { cur.tien += row.so_co; cur.so_dong += 1; if (row.ngay < cur.ngay) cur.ngay = row.ngay; }
      else traHangMap.set(k, { ngay: row.ngay, so_ct: row.so_ct, so_dong: 1, tien: row.so_co });
    } else if (/^642/.test(tk) && row.so_co > 0) {
      khauTru.push({ ngay: row.ngay, so_ct: row.so_ct, dien_giai: row.dien_giai || 'Khấu trừ chi phí', tien: row.so_co });
    } else if (row.so_co > 0) {
      traTien.push({ ngay: row.ngay, so_ct: row.so_ct, dien_giai: row.dien_giai || 'Thu tiền', tien: row.so_co });
    }
  }
  const muaHang: VoucherItem[] = [...muaMap.values()].sort((a, b) => a.ngay.localeCompare(b.ngay));
  const traHang: VoucherItem[] = [...traHangMap.values()].sort((a, b) => a.ngay.localeCompare(b.ngay));

  const tongMua = muaHang.reduce((s, x) => s + x.tien, 0);
  const tongTra = traTien.reduce((s, x) => s + x.tien, 0);
  const tongKhau = khauTru.reduce((s, x) => s + x.tien, 0);
  const tongTraHang = traHang.reduce((s, x) => s + x.tien, 0);
  const cuoiKy = dauKyBaoCao + tongMua - tongTra - tongKhau - tongTraHang;

  return NextResponse.json({
    dau_ky: dauKyBaoCao,
    mua_hang: muaHang.slice(0, 100),
    tra_hang: traHang.slice(0, 100),
    tra_tien: traTien.slice(0, 100),
    khau_tru: khauTru.slice(0, 100),
    dieu_chinh: dieuChinh.slice(0, 100),
    cuoi_ky: cuoiKy,
  });
}
