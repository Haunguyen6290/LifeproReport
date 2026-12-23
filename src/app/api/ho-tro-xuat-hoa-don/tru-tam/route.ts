import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, parseKho, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';
import { parseDot } from '@/lib/ho-tro-xuat-hoa-don/calc';

const ALL_KHOS = ['HN', 'HCM'] as const;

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
  const dmRes = await fetchAllRows<{ ma_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
    db.from('dm_thue').select('ma_thue,cap1,cap2').range(from, to),
  );
  if (dmRes.error) return NextResponse.json({ error: dmRes.error.message }, { status: 500 });

  const hdRows: { dong: any[] | null }[] = [];
  if (kho !== 'ALL') {
    const hdRes = await fetchAllRows<{ dong: any[] | null }>((from, to) =>
      db.from('hoa_don_xuat').select('dong').eq('ngay', ngay).eq('kho', kho).range(from, to),
    );
    if (hdRes.error) return NextResponse.json({ error: hdRes.error.message }, { status: 500 });
    hdRows.push(...hdRes.data);
  } else {
    // ALL mode: trừ tạm đúng theo ngày tồn mới nhất <= ngay của riêng từng kho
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
      const hdRes = await fetchAllRows<{ dong: any[] | null }>((from, to) =>
        db.from('hoa_don_xuat').select('dong').eq('ngay', effNgay).eq('kho', k).range(from, to),
      );
      if (hdRes.error) return NextResponse.json({ error: hdRes.error.message }, { status: 500 });
      hdRows.push(...hdRes.data);
    }
  }

  const sumByMa = new Map<string, number>();
  for (const r of hdRows) {
    for (const d of (r.dong ?? []) as any[]) {
      const ma = String(d.ma ?? '').trim();
      const sl = parseDot(d.sl);
      if (!ma || sl <= 0) continue;
      sumByMa.set(ma, (sumByMa.get(ma) ?? 0) + sl);
    }
  }

  const cap1ByMa = new Map<string, string>();
  const cap2ByMa = new Map<string, string>();
  for (const d of dmRes.data) {
    const c1 = String(d.cap1 ?? '').trim().toUpperCase();
    const c2 = String(d.cap2 ?? '').trim().toUpperCase();
    if (c1) cap1ByMa.set(d.ma_thue, c1);
    if (c2) cap2ByMa.set(d.ma_thue, c2);
  }

  const sumByCap = new Map<string, number>();
  const sumByCap2 = new Map<string, number>();
  for (const [ma, sl] of sumByMa) {
    const c1 = cap1ByMa.get(ma);
    if (c1) sumByCap.set(c1, (sumByCap.get(c1) ?? 0) + sl);
    const c2 = cap2ByMa.get(ma);
    if (c2) sumByCap2.set(c2, (sumByCap2.get(c2) ?? 0) + sl);
  }

  return NextResponse.json({
    ngay,
    kho,
    byMa: Object.fromEntries(sumByMa),
    byCap: Object.fromEntries(sumByCap),
    byCap2: Object.fromEntries(sumByCap2),
  });
}
