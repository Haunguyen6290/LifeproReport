import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, parseKho } from '@/lib/ho-tro-xuat-hoa-don/server';
import { parseDot } from '@/lib/ho-tro-xuat-hoa-don/calc';
import { normMaKH } from '@/lib/makh';

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const sp = new globalThis.URL(req.url).searchParams;
  const maKhRaw = sp.get('ma_kh')?.trim() ?? '';
  const maKh = normMaKH(maKhRaw);
  const tu = sp.get('tu')?.trim() ?? '';
  const den = sp.get('den')?.trim() ?? '';
  const kho = parseKho(sp.get('kho'), false);
  if (!maKh) return NextResponse.json({ error: 'Thiếu ma_kh' }, { status: 400 });
  if (!isValidIsoDate(tu) || !isValidIsoDate(den)) {
    return NextResponse.json({ error: 'Từ/đến ngày không hợp lệ (YYYY-MM-DD)' }, { status: 400 });
  }
  if (!kho || kho === 'ALL') {
    return NextResponse.json({ error: 'Kho phải là HN hoặc HCM' }, { status: 400 });
  }

  const db = getInvoiceAdmin();
  const salesRes = await fetchAllRows<any>(
    (from, to) =>
      db
        .from('sales_rows')
        .select('ma_vt,ten_vt,so_luong,thanh_tien,ma_kh,ten_kh')
        .eq('ma_kh', maKh)
        .gte('ngay', tu)
        .lte('ngay', den)
        .range(from, to),
    1000,
    10000,
  );
  if (salesRes.error) return NextResponse.json({ error: salesRes.error.message }, { status: 500 });

  const agg = new Map<string, { ma_vt: string; ten_vt: string; sl: number; tt: number }>();
  for (const r of salesRes.data) {
    const ma = String(r.ma_vt ?? '').trim() || String(r.ten_vt ?? '').trim();
    if (!ma) continue;
    const cur = agg.get(ma) ?? { ma_vt: String(r.ma_vt ?? ma), ten_vt: String(r.ten_vt ?? ''), sl: 0, tt: 0 };
    cur.sl += Number(r.so_luong ?? 0);
    cur.tt += Number(r.thanh_tien ?? 0);
    agg.set(ma, cur);
  }
  const list = [...agg.values()].sort((a, b) => b.tt - a.tt).slice(0, 30);

  // Xác định ngày tồn thuế & tồn thực hiệu lực riêng theo đúng kho (tránh lệch ngày giữa 2 file)
  let ngayEff = den;
  {
    const { data: chk } = await db.from('ton_thue_ngay').select('ngay').eq('ngay', ngayEff).eq('kho', kho).limit(1);
    if (!chk?.length) {
      const { data: near } = await db.from('ton_thue_ngay').select('ngay').eq('kho', kho).order('ngay', { ascending: false }).limit(1);
      if (near?.[0]?.ngay) ngayEff = String((near[0] as { ngay: string }).ngay);
    }
  }
  let ngayThucEff = ngayEff;
  {
    const { data: chk } = await db.from('ton_thuc_ngay').select('ngay').eq('ngay', ngayThucEff).eq('kho', kho).limit(1);
    if (!chk?.length) {
      const { data: near } = await db.from('ton_thuc_ngay').select('ngay').eq('kho', kho).order('ngay', { ascending: false }).limit(1);
      if (near?.[0]?.ngay) ngayThucEff = String((near[0] as { ngay: string }).ngay);
    }
  }

  const [dmThueRes, dmThucRes, tThueRes, tThucRes, hdRes] = await Promise.all([
    fetchAllRows<{ ma_thue: string; ten_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thue').select('ma_thue,ten_thue,cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ ma_thuc: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thuc').select('ma_thuc,cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ ma_thue: string; sl_ton: number | null }>((from, to) =>
      db.from('ton_thue_ngay').select('ma_thue,sl_ton').eq('ngay', ngayEff).eq('kho', kho).range(from, to),
    ),
    fetchAllRows<{ ma_thuc: string; sl_kha_dung: number | null }>((from, to) =>
      db.from('ton_thuc_ngay').select('ma_thuc,sl_kha_dung').eq('ngay', ngayThucEff).eq('kho', kho).range(from, to),
    ),
    fetchAllRows<{ dong: any[] | null }>((from, to) =>
      db.from('hoa_don_xuat').select('dong').eq('ngay', ngayEff).eq('kho', kho).range(from, to),
    ),
  ]);

  const err = dmThueRes.error || dmThucRes.error || tThueRes.error || tThucRes.error || hdRes.error;
  if (err) return NextResponse.json({ error: err.message }, { status: 500 });

  const thueByMa = new Map(tThueRes.data.map((r) => [r.ma_thue, Number(r.sl_ton ?? 0)]));
  const thucByMa = new Map(tThucRes.data.map((r) => [r.ma_thuc, Number(r.sl_kha_dung ?? 0)]));

  // Ưu tiên ánh xạ cap1 -> ma_thue thuộc đúng kho đang xem (tránh lẫn mã HN <-> HCM khi chung cap1)
  const capMap = new Map<string, { ma_thue: string; ten_thue: string; cap1: string | null; cap2: string | null }>();
  for (const d of dmThueRes.data) {
    if (!thueByMa.has(d.ma_thue)) continue;
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    if (c1 && !capMap.has(c1)) capMap.set(c1, d);
  }
  for (const d of dmThueRes.data) {
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    if (c1 && !capMap.has(c1)) capMap.set(c1, d);
  }
  const capByMaThuc = new Map(dmThucRes.data.map((d) => [d.ma_thuc, d] as const));
  const cap1ByMaThue = new Map<string, string>();
  const cap2ByMaThue = new Map<string, string>();
  for (const d of dmThueRes.data) {
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    const c2 = String(d.cap2 || '').trim().toUpperCase();
    if (c1) cap1ByMaThue.set(d.ma_thue, c1);
    if (c2) cap2ByMaThue.set(d.ma_thue, c2);
  }

  const truByCap1 = new Map<string, number>();
  const truByCap2 = new Map<string, number>();
  for (const h of hdRes.data) {
    for (const d of (h.dong ?? []) as any[]) {
      const ma = String(d.ma ?? '').trim();
      const sl = parseDot(d.sl);
      if (!ma || sl <= 0) continue;
      const c1 = cap1ByMaThue.get(ma);
      if (c1) truByCap1.set(c1, (truByCap1.get(c1) ?? 0) + sl);
      const c2 = cap2ByMaThue.get(ma);
      if (c2) truByCap2.set(c2, (truByCap2.get(c2) ?? 0) + sl);
    }
  }

  const thucCap = new Map<string, number>();
  const thucCap2 = new Map<string, number>();
  for (const d of dmThucRes.data) {
    const cap1U = String(d.cap1 || '').trim().toUpperCase();
    const cap2U = String(d.cap2 || '').trim().toUpperCase();
    if (cap1U) thucCap.set(cap1U, (thucCap.get(cap1U) ?? 0) + (thucByMa.get(d.ma_thuc) ?? 0));
    if (cap2U) thucCap2.set(cap2U, (thucCap2.get(cap2U) ?? 0) + (thucByMa.get(d.ma_thuc) ?? 0));
  }

  const capThue = new Map<string, number>();
  const capThue2 = new Map<string, number>();
  for (const d of dmThueRes.data) {
    const cap1U = String(d.cap1 || '').trim().toUpperCase();
    const cap2U = String(d.cap2 || '').trim().toUpperCase();
    if (cap1U) capThue.set(cap1U, (capThue.get(cap1U) ?? 0) + (thueByMa.get(d.ma_thue) ?? 0));
    if (cap2U) capThue2.set(cap2U, (capThue2.get(cap2U) ?? 0) + (thueByMa.get(d.ma_thue) ?? 0));
  }

  const enriched = list
    .map((x) => {
      const dmT = capByMaThuc.get(x.ma_vt);
      const cap1 = dmT?.cap1 ?? '';
      const cap2 = dmT?.cap2 ?? '';
      const cap1U = String(cap1 || '').trim().toUpperCase();
      const cap2U = String(cap2 || '').trim().toUpperCase();
      const thue = cap1U ? (capMap.get(cap1U) ?? null) : null;
      const ma_thue = thue?.ma_thue ?? x.ma_vt;
      const ten_thue = thue?.ten_thue ?? x.ten_vt;
      const ton_thue1 = cap1U ? Math.max(0, (capThue.get(cap1U) ?? 0) - (truByCap1.get(cap1U) ?? 0)) : 0;
      const ton_thuc1 = cap1U ? (thucCap.get(cap1U) ?? 0) : 0;
      const ton_thue2 = cap2U ? Math.max(0, (capThue2.get(cap2U) ?? 0) - (truByCap2.get(cap2U) ?? 0)) : '—';
      const ton_thuc2 = cap2U ? (thucCap2.get(cap2U) ?? 0) : '—';
      const cleanTenThuc = String(x.ten_vt ?? '').replace(/^\s*\[[^\]]*\]\s*/, '').trim() || String(x.ten_vt ?? '');
      return {
        ma_thuc: x.ma_vt,
        ten_thuc: cleanTenThuc,
        ma_thue,
        ten_thue,
        cap1,
        cap2,
        ton_thue1,
        ton_thuc1,
        ton_thue2,
        ton_thuc2,
        sl: x.sl,
        tt: x.tt,
      };
    })
    .sort((a, b) => b.tt - a.tt)
    .slice(0, 10);

  return NextResponse.json({ rows: enriched, total: list.length, ngay_ton: ngayEff });
}
