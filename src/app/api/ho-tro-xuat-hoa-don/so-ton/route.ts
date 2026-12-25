import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, parseKho, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';

const ALL_KHOS = ['HN', 'HCM'] as const;

async function fetchThucPerMa(
  db: ReturnType<typeof getInvoiceAdmin>,
  ngay: string,
  kho: 'HN' | 'HCM' | 'ALL',
): Promise<{ data: Record<string, number>; error: { message: string } | null }> {
  const thucPerMa: Record<string, number> = {};
  if (kho !== 'ALL') {
    const res = await fetchAllRows<{ ma_thuc: string; sl_kha_dung: number | null }>((from, to) =>
      db.from('ton_thuc_ngay').select('ma_thuc,sl_kha_dung').eq('ngay', ngay).eq('kho', kho).range(from, to),
    );
    if (res.error) return { data: {}, error: res.error };
    for (const r of res.data) {
      thucPerMa[r.ma_thuc] = (thucPerMa[r.ma_thuc] ?? 0) + Number(r.sl_kha_dung ?? 0);
    }
    return { data: thucPerMa, error: null };
  }

  // ALL mode: lấy ngày mới nhất <= ngay của riêng từng kho để khớp fn_so_ton_4cot
  for (const k of ALL_KHOS) {
    const { data: latest, error: lErr } = await db
      .from('ton_thuc_ngay')
      .select('ngay')
      .eq('kho', k)
      .lte('ngay', ngay)
      .order('ngay', { ascending: false })
      .limit(1);
    if (lErr) return { data: {}, error: lErr };
    const effNgay = (latest?.[0] as { ngay?: string } | undefined)?.ngay;
    if (!effNgay) continue;
    const res = await fetchAllRows<{ ma_thuc: string; sl_kha_dung: number | null }>((from, to) =>
      db.from('ton_thuc_ngay').select('ma_thuc,sl_kha_dung').eq('ngay', effNgay).eq('kho', k).range(from, to),
    );
    if (res.error) return { data: {}, error: res.error };
    for (const r of res.data) {
      thucPerMa[r.ma_thuc] = (thucPerMa[r.ma_thuc] ?? 0) + Number(r.sl_kha_dung ?? 0);
    }
  }
  return { data: thucPerMa, error: null };
}

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  const sp = new globalThis.URL(req.url).searchParams;
  const ngay = (sp.get('ngay') || todayVN()).trim();
  const kho = parseKho(sp.get('kho'), true);
  if (!isValidIsoDate(ngay)) {
    return NextResponse.json({ error: 'Ngày không hợp lệ' }, { status: 400 });
  }
  if (!kho) {
    return NextResponse.json({ error: 'Kho không hợp lệ (HN / HCM / ALL)' }, { status: 400 });
  }

  const db = getInvoiceAdmin();
  // Gọi RPC fn_so_ton_4cot có phân trang (tránh cắt cụt 1.000 dòng PostgREST)
  const rpcRes = await fetchAllRows<Record<string, unknown>>((from, to) =>
    db.rpc('fn_so_ton_4cot', { p_ngay: ngay, p_kho: kho }).range(from, to),
  );
  if (!rpcRes.error) {
    const tThucRes = await fetchThucPerMa(db, ngay, kho);
    if (tThucRes.error) return NextResponse.json({ error: tThucRes.error.message }, { status: 500 });
    return NextResponse.json({ ngay, kho, rows: rpcRes.data, thucPerMa: tThucRes.data });
  }

  // Fallback: đọc 4 bảng với phân trang đầy đủ
  const [thueRes, dmThucRes, tThucRes] = await Promise.all([
    fetchAllRows<{ ma_thue: string; ten_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thue').select('ma_thue,ten_thue,cap1,cap2').range(from, to),
    ),
    fetchAllRows<{ ma_thuc: string; cap1: string | null; cap2: string | null }>((from, to) =>
      db.from('dm_thuc').select('ma_thuc,cap1,cap2').range(from, to),
    ),
    fetchThucPerMa(db, ngay, kho),
  ]);
  const baseErr = thueRes.error || dmThucRes.error || tThucRes.error;
  if (baseErr) return NextResponse.json({ error: baseErr.message }, { status: 500 });

  const thueByMa = new Map<string, number>();
  if (kho !== 'ALL') {
    const tThueRes = await fetchAllRows<{ ma_thue: string; sl_ton: number | null }>((from, to) =>
      db.from('ton_thue_ngay').select('ma_thue,sl_ton').eq('ngay', ngay).eq('kho', kho).range(from, to),
    );
    if (tThueRes.error) return NextResponse.json({ error: tThueRes.error.message }, { status: 500 });
    for (const r of tThueRes.data) thueByMa.set(r.ma_thue, (thueByMa.get(r.ma_thue) ?? 0) + Number(r.sl_ton || 0));
  } else {
    for (const k of ALL_KHOS) {
      const { data: latest } = await db
        .from('ton_thue_ngay')
        .select('ngay')
        .eq('kho', k)
        .lte('ngay', ngay)
        .order('ngay', { ascending: false })
        .limit(1);
      const effNgay = (latest?.[0] as { ngay?: string } | undefined)?.ngay;
      if (!effNgay) continue;
      const tThueRes = await fetchAllRows<{ ma_thue: string; sl_ton: number | null }>((from, to) =>
        db.from('ton_thue_ngay').select('ma_thue,sl_ton').eq('ngay', effNgay).eq('kho', k).range(from, to),
      );
      if (tThueRes.error) return NextResponse.json({ error: tThueRes.error.message }, { status: 500 });
      for (const r of tThueRes.data) thueByMa.set(r.ma_thue, (thueByMa.get(r.ma_thue) ?? 0) + Number(r.sl_ton || 0));
    }
  }

  const thucCap = new Map<string, number>();
  const thucCap2 = new Map<string, number>();
  for (const d of dmThucRes.data) {
    const sl = tThucRes.data[d.ma_thuc] ?? 0;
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
    .filter((d) => thueByMa.has(d.ma_thue))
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
        ton_thue2: cap2U ? (cap2Thue.get(cap2U) ?? 0) : null,
        ton_thuc2: cap2U ? (thucCap2.get(cap2U) ?? 0) : null,
        thua: tonThue1 - tonThuc1,
      };
    })
    .sort((a, b) => a.ma_thue.localeCompare(b.ma_thue));

  return NextResponse.json({ ngay, kho, rows, thucPerMa: tThucRes.data });
}
