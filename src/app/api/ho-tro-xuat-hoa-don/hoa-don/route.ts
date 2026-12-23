import { NextRequest, NextResponse } from 'next/server';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, parseKho, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';
import { parseDot } from '@/lib/ho-tro-xuat-hoa-don/calc';

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const sp = new globalThis.URL(req.url).searchParams;
  const khoParam = sp.get('kho');
  const kho = khoParam ? parseKho(khoParam, true) : 'ALL';
  if (!kho) return NextResponse.json({ error: 'Kho không hợp lệ (HN / HCM / ALL)' }, { status: 400 });
  const db = getInvoiceAdmin();
  let q = db.from('hoa_don_xuat').select('*');
  if (kho !== 'ALL') q = q.eq('kho', kho);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rows: data ?? [] });
}

export async function POST(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });

  try {
    const body = await req.json().catch(() => ({}));
    const dongIn: any[] = Array.isArray(body.dong) ? body.dong : [];
    const ngayEff: string = String(body.ngay || todayVN()).trim();
    const kho = parseKho(body.kho, false);
    if (!isValidIsoDate(ngayEff)) {
      return NextResponse.json({ error: 'Ngày không hợp lệ (YYYY-MM-DD)' }, { status: 400 });
    }
    if (!kho || kho === 'ALL') {
      return NextResponse.json({ error: 'Kho xuất hóa đơn phải là HN hoặc HCM' }, { status: 400 });
    }

    const validDong = dongIn
      .map((d: any) => ({
        ma: String(d.ma ?? '').trim(),
        ten: String(d.ten ?? '').trim(),
        sl: parseDot(d.sl),
        giaChua: parseDot(d.giaChua),
        giaDa: parseDot(d.giaDa),
        vat: Number(d.vat ?? 10),
      }))
      .filter((d) => d.ma && d.sl > 0);

    if (validDong.length === 0) {
      return NextResponse.json({ error: 'Chưa có dòng hóa đơn hợp lệ (cần mã và số lượng > 0)' }, { status: 400 });
    }

    const tongVatServer = validDong.reduce((s, d) => s + d.sl * d.giaDa, 0);
    if (tongVatServer <= 0) {
      return NextResponse.json({ error: 'Tổng tiền hóa đơn phải lớn hơn 0' }, { status: 400 });
    }

    const db = getInvoiceAdmin();

    // Server-side oversell guard: gom theo cap1 đầy đủ (không bỏ sót mã thuế cùng cap1) + xử lý cả mã không có cap1
    const needByMa = new Map<string, number>();
    for (const d of validDong) {
      needByMa.set(d.ma, (needByMa.get(d.ma) ?? 0) + d.sl);
    }

    // Tải toàn bộ dm_thue (có phân trang) để gom đúng mọi mã cùng cap1
    const [dmRes, tonRes, hdRes] = await Promise.all([
      fetchAllRows<{ ma_thue: string; cap1: string | null }>((from, to) =>
        db.from('dm_thue').select('ma_thue,cap1').range(from, to),
      ),
      fetchAllRows<{ ma_thue: string; sl_ton: number | null }>((from, to) =>
        db.from('ton_thue_ngay').select('ma_thue,sl_ton').eq('ngay', ngayEff).eq('kho', kho).range(from, to),
      ),
      fetchAllRows<{ dong: any[] | null }>((from, to) =>
        db.from('hoa_don_xuat').select('dong').eq('ngay', ngayEff).eq('kho', kho).range(from, to),
      ),
    ]);

    if (dmRes.error) return NextResponse.json({ error: dmRes.error.message }, { status: 500 });
    if (tonRes.error) return NextResponse.json({ error: tonRes.error.message }, { status: 500 });
    if (hdRes.error) return NextResponse.json({ error: hdRes.error.message }, { status: 500 });

    const capByMa = new Map<string, string>();
    for (const r of dmRes.data) {
      capByMa.set(r.ma_thue, String(r.cap1 ?? '').trim().toUpperCase());
    }

    const tonByCap = new Map<string, number>();
    const tonByMa = new Map<string, number>();
    for (const r of tonRes.data) {
      const sl = Number(r.sl_ton ?? 0);
      tonByMa.set(r.ma_thue, (tonByMa.get(r.ma_thue) ?? 0) + sl);
      const c = capByMa.get(r.ma_thue) ?? '';
      if (c) tonByCap.set(c, (tonByCap.get(c) ?? 0) + sl);
    }

    const truByCap = new Map<string, number>();
    const truByMa = new Map<string, number>();
    for (const h of hdRes.data) {
      for (const d of (h.dong ?? []) as any[]) {
        const ma = String(d.ma ?? '').trim();
        const sl = parseDot(d.sl);
        if (!ma || sl <= 0) continue;
        truByMa.set(ma, (truByMa.get(ma) ?? 0) + sl);
        const c = capByMa.get(ma) ?? '';
        if (c) truByCap.set(c, (truByCap.get(c) ?? 0) + sl);
      }
    }

    const needByCap = new Map<string, number>();
    const needNoCap = new Map<string, number>();
    for (const [ma, sl] of needByMa) {
      const c = capByMa.get(ma) ?? '';
      if (c) needByCap.set(c, (needByCap.get(c) ?? 0) + sl);
      else needNoCap.set(ma, (needNoCap.get(ma) ?? 0) + sl);
    }

    for (const [cap, needSl] of needByCap) {
      const ton = tonByCap.get(cap) ?? 0;
      const tru = truByCap.get(cap) ?? 0;
      const avail = ton - tru;
      if (needSl > avail) {
        return NextResponse.json(
          { error: `Vượt tồn thuế (${ngayEff} · Kho ${kho}): nhóm ${cap} cần ${needSl}, còn ${Math.max(0, avail)} (tồn ${ton} - đã trừ ${tru})` },
          { status: 409 },
        );
      }
    }
    for (const [ma, needSl] of needNoCap) {
      const ton = tonByMa.get(ma) ?? 0;
      const tru = truByMa.get(ma) ?? 0;
      const avail = ton - tru;
      if (needSl > avail) {
        return NextResponse.json(
          { error: `Vượt tồn thuế (${ngayEff} · Kho ${kho}): mã ${ma} cần ${needSl}, còn ${Math.max(0, avail)} (tồn ${ton} - đã trừ ${tru})` },
          { status: 409 },
        );
      }
    }

    const uid = perm.userId ?? null;
    const { error } = await db.from('hoa_don_xuat').insert({
      ngay: ngayEff,
      kho,
      khach_ma: body.khach_ma ?? null,
      khach_ten: body.khach_ten ?? null,
      tu_ngay: body.tu_ngay ?? null,
      den_ngay: body.den_ngay ?? null,
      tong_vat: tongVatServer,
      dong: validDong.map((d) => ({
        ma: d.ma,
        ten: d.ten,
        sl: String(d.sl),
        giaChua: String(d.giaChua),
        giaDa: String(d.giaDa),
        vat: d.vat,
      })),
      created_by: uid,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    try {
      const { data: me } = uid ? await db.from('profiles').select('full_name').eq('id', uid).single() : { data: null };
      await db.from('audit_logs').insert({
        actor_id: uid,
        action: 'Lưu & Xuất hóa đơn',
        entity_type: 'hoa_don_xuat',
        entity_id: null,
        details: {
          ngay: ngayEff,
          kho,
          khach_ma: body.khach_ma ?? null,
          khach_ten: body.khach_ten ?? null,
          tong_vat: tongVatServer,
          so_dong: validDong.length,
          full_name: (me as { full_name?: string } | null)?.full_name ?? '',
        },
      });
    } catch { /* không chặn kết quả lưu */ }

    return NextResponse.json({ ok: true, ngay: ngayEff, tong_vat: tongVatServer });
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Lỗi hệ thống' }, { status: 500 });
  }
}
