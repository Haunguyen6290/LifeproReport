import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const ngay = (new globalThis.URL(req.url).searchParams.get('ngay') || todayVN()).trim();
  if (!isValidIsoDate(ngay)) {
    return NextResponse.json({ error: 'Ngày không hợp lệ' }, { status: 400 });
  }

  const db = getInvoiceAdmin();
  // Thử RPC nếu có, fallback về tính tay
  const { data: rpc, error: rpcErr } = await db.rpc('fn_so_ton_4cot', { p_ngay: ngay });
  if (!rpcErr && rpc) {
    const tThucRpc = await fetchAllRows<{ ma_thuc: string; sl_kha_dung: number | null }>((from, to) =>
      db.from('ton_thuc_ngay').select('ma_thuc,sl_kha_dung').eq('ngay', ngay).range(from, to),
    );
    const thucPerMa: Record<string, number> = {};
    for (const r of tThucRpc.data) thucPerMa[r.ma_thuc] = Number(r.sl_kha_dung ?? 0);
    return NextResponse.json({ ngay, rows: rpc, thucPerMa });
  }

  // Fallback: đọc 4 bảng với phân trang đầy đủ (tránh cắt cụt 1.000 dòng)
  const [thueRes, tThueRes, tThucRes, dmThucRes] = await Promise.all([
    fetchAllRows<{ ma_thue: string; ten_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thue').select('ma_thue,ten_thue,cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ ma_thue: string; sl_ton: number | null }>((from, to) =>
      db.from('ton_thue_ngay').select('ma_thue,sl_ton').eq('ngay', ngay).range(from, to),
    ),
    fetchAllRows<{ ma_thuc: string; sl_kha_dung: number | null }>((from, to) =>
      db.from('ton_thuc_ngay').select('ma_thuc,sl_kha_dung').eq('ngay', ngay).range(from, to),
    ),
    fetchAllRows<{ ma_thuc: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thuc').select('ma_thuc,cap1,cap2').range(from, to),
    ),
  ]);

  const err = thueRes.error || tThueRes.error || tThucRes.error || dmThucRes.error;
  if (err) return NextResponse.json({ error: err.message }, { status: 500 });

  const thueByMa = new Map(tThueRes.data.map((r) => [r.ma_thue, Number(r.sl_ton || 0)]));
  const thucByMa = new Map(tThucRes.data.map((r) => [r.ma_thuc, Number(r.sl_kha_dung || 0)]));

  const thucCap = new Map<string, number>();
  const thucCap2 = new Map<string, number>();
  for (const d of dmThucRes.data) {
    const sl = thucByMa.get(d.ma_thuc) ?? 0;
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    const c2 = String(d.cap2 || '').trim().toUpperCase();
    if (c1) thucCap.set(c1, (thucCap.get(c1) ?? 0) + sl);
    if (c2) thucCap2.set(c2, (thucCap2.get(c2) ?? 0) + sl);
  }

  const capMapThue = new Map<string, number>();
  const cap2Thue = new Map<string, number>();
  for (const d of thueRes.data) {
    const sl = thueByMa.get(d.ma_thue) ?? 0;
    const c1 = String(d.cap1 || '').trim().toUpperCase();
    const c2 = String(d.cap2 || '').trim().toUpperCase();
    if (c1) capMapThue.set(c1, (capMapThue.get(c1) ?? 0) + sl);
    if (c2) cap2Thue.set(c2, (cap2Thue.get(c2) ?? 0) + sl);
  }

  const rows = thueRes.data
    .map((d) => {
      const cap1U = String(d.cap1 || '').trim().toUpperCase();
      const cap2U = String(d.cap2 || '').trim().toUpperCase();
      const tonThue1 = cap1U ? (capMapThue.get(cap1U) ?? 0) : (thueByMa.get(d.ma_thue) ?? 0);
      const tonThuc1 = cap1U ? (thucCap.get(cap1U) ?? 0) : 0;
      return {
        ma_thue: d.ma_thue,
        ten_thue: d.ten_thue,
        cap1: d.cap1 || '',
        cap2: d.cap2 || '',
        ton_thue1: tonThue1,
        ton_thuc1: tonThuc1,
        ton_thue2: cap2U ? (cap2Thue.get(cap2U) ?? 0) : '—',
        ton_thuc2: cap2U ? (thucCap2.get(cap2U) ?? 0) : '—',
        thua: tonThue1 - tonThuc1,
      };
    })
    .sort((a, b) => a.ma_thue.localeCompare(b.ma_thue));

  const thucPerMa: Record<string, number> = {};
  for (const [k, v] of thucByMa.entries()) thucPerMa[k] = v;

  return NextResponse.json({ ngay, rows, thucPerMa });
}
