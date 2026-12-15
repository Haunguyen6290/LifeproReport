import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';

// Tong hop: A(1)=ma_thuc, L(12)=sl_kha_dung ; TK: B(2)=ma_thue, C3=ten, D4=sl, F6=gia, G7=vat
function parseTongHop(raw: unknown[][]): { ma: string; sl: number }[] {
  const byMa = new Map<string, number>();
  for (let r = 0; r < raw.length; r++) {
    const row = raw[r] as any[];
    if (!row || r < 7) continue;
    const a = row[0] != null ? String(row[0]).replace(/^'/, '').trim() : '';
    if (!a || a === 'Mã số' || a === '1' || a === 'LIFE PRO' || a.toLowerCase().includes('tổng')) continue;
    const slRaw = row[11]; // L = index 11
    const sl = slRaw == null || slRaw === '' ? 0 : Number(String(slRaw).replace(/,/g, ''));
    byMa.set(a, (byMa.get(a) ?? 0) + (isNaN(sl) ? 0 : sl));
  }
  return [...byMa.entries()].map(([ma, sl]) => ({ ma, sl }));
}

function parseTK(raw: unknown[][]): { ma: string; ten: string; sl: number; gia: number; vat: number }[] {
  const byMa = new Map<string, { ma: string; ten: string; sl: number; gia: number; vat: number }>();
  for (let r = 0; r < raw.length; r++) {
    const row = raw[r] as any[];
    if (!row || r < 3) continue; // header rows 1-3
    const b = row[1] != null ? String(row[1]).replace(/^'/, '').trim() : '';
    if (!b || b === 'Mã') continue;
    const ten = row[2] != null ? String(row[2]).replace(/^'/, '').trim() : '';
    const sl = Number(row[3] ?? 0);
    const gia = Math.round(Number(row[5] ?? 0));
    const vatRaw = row[6] != null ? String(row[6]).replace(/^'/, '').trim() : '10';
    const vat = parseInt(vatRaw, 10);
    const vatNorm = [0, 5, 8, 10].includes(vat) ? vat : 10;
    const slNum = isNaN(sl) ? 0 : sl;
    const giaNum = isNaN(gia) ? 0 : gia;
    const prev = byMa.get(b);
    if (prev) {
      prev.sl += slNum;
      if (ten) prev.ten = ten;
      if (giaNum > 0) prev.gia = giaNum;
    } else {
      byMa.set(b, { ma: b, ten, sl: slNum, gia: giaNum, vat: vatNorm });
    }
  }
  return [...byMa.values()];
}

export async function GET(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  const kind = new globalThis.URL(req.url).searchParams.get('kind');
  if (kind === 'nearest') {
    const db = getInvoiceAdmin();
    const { data } = await db.from('ton_thue_ngay').select('ngay').order('ngay', { ascending: false }).limit(1);
    const ngay = (data as { ngay?: string }[] | null)?.[0]?.ngay ?? todayVN();
    return NextResponse.json({ ngay });
  }
  return NextResponse.json({ error: 'Use POST' }, { status: 400 });
}

export async function POST(req: NextRequest) {
  const perm = await checkInvoicePerm(req);
  if (!perm.ok) return NextResponse.json({ error: 'Không có quyền' }, { status: 403 });
  try {
    const form = await req.formData();
    const file = form.get('file') as File | null;
    const kind = String(form.get('kind') ?? '').trim(); // 'thue' | 'thuc'
    const ngay = String(form.get('ngay') ?? todayVN()).trim();
    if (!file) return NextResponse.json({ error: 'Chưa có file' }, { status: 400 });
    if (!['thue', 'thuc'].includes(kind)) return NextResponse.json({ error: 'kind phải là thue/thuc' }, { status: 400 });
    if (!isValidIsoDate(ngay)) return NextResponse.json({ error: 'Ngày không hợp lệ (YYYY-MM-DD)' }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: 'File quá lớn (>15MB)' }, { status: 400 });

    const buf = Buffer.from(await file.arrayBuffer());
    if (!buf.length) return NextResponse.json({ error: 'File rỗng' }, { status: 400 });
    let wb: XLSX.WorkBook;
    try { wb = XLSX.read(buf, { type: 'buffer' }); } catch { return NextResponse.json({ error: 'Không đọc được file Excel' }, { status: 400 }); }
    if (!wb.SheetNames.length) return NextResponse.json({ error: 'File không có sheet' }, { status: 400 });
    const sheetName = wb.SheetNames[0];
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null }) as unknown[][];
    if (!raw.length) return NextResponse.json({ error: 'Sheet rỗng' }, { status: 400 });
    const db = getInvoiceAdmin();

    if (kind === 'thue') {
      const rows = parseTK(raw);
      if (!rows.length) return NextResponse.json({ error: 'Không đọc được dòng nào từ file tồn thuế' }, { status: 400 });

      const allMaThue = rows.map((r) => r.ma);
      const existingThue: { ma_thue: string }[] = [];
      for (let i = 0; i < allMaThue.length; i += 500) {
        const chunk = allMaThue.slice(i, i + 500);
        const { data, error } = await db.from('dm_thue').select('ma_thue').in('ma_thue', chunk);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        existingThue.push(...((data ?? []) as { ma_thue: string }[]));
      }
      const existSet = new Set(existingThue.map((r) => r.ma_thue));
      const toInsertThue = rows
        .filter((r) => !existSet.has(r.ma))
        .map((r) => ({ ma_thue: r.ma, ten_thue: r.ten, gia_chua_vat: r.gia, vat: r.vat }));
      for (let i = 0; i < toInsertThue.length; i += 500) {
        const { error } = await db.from('dm_thue').insert(toInsertThue.slice(i, i + 500));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Cập nhật tên & giá chưa VAT cho mã đã có (bulk upsert theo lô, giữ nguyên cap1/cap2)
      const nowIso = new Date().toISOString();
      const existingUpdates = rows
        .filter((r) => existSet.has(r.ma))
        .map((r) => ({ ma_thue: r.ma, ten_thue: r.ten, gia_chua_vat: r.gia, vat: r.vat, updated_at: nowIso }));
      for (let i = 0; i < existingUpdates.length; i += 500) {
        const { error } = await db.from('dm_thue').upsert(existingUpdates.slice(i, i + 500), { onConflict: 'ma_thue' });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Xóa tồn thuế cũ + hóa đơn trừ tạm của ngày này (import tồn thuế mới = reset từ đầu ngày)
      const delTon = await db.from('ton_thue_ngay').delete().eq('ngay', ngay);
      if (delTon.error) return NextResponse.json({ error: delTon.error.message }, { status: 500 });
      const delHd = await db.from('hoa_don_xuat').delete().eq('ngay', ngay);
      if (delHd.error) return NextResponse.json({ error: delHd.error.message }, { status: 500 });

      const toIns = rows.map((r) => ({ ngay, ma_thue: r.ma, sl_ton: r.sl, gia_chua_vat: r.gia, vat: r.vat }));
      for (let i = 0; i < toIns.length; i += 1000) {
        const { error } = await db.from('ton_thue_ngay').insert(toIns.slice(i, i + 1000));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const [missRes, capsRes] = await Promise.all([
        fetchAllRows<{ ma_thue: string; ten_thue: string; cap1: string | null; cap2: string | null }>((from, to) =>
          db.from('dm_thue').select('ma_thue,ten_thue,cap1,cap2').or('cap1.is.null,cap1.eq.').range(from, to),
        ),
        fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
          db.from('dm_thue').select('cap1,cap2').range(from, to),
        ),
      ]);
      const capList = [...new Set(capsRes.data.flatMap((r) => [r.cap1, r.cap2]).filter(Boolean) as string[])].sort();
      return NextResponse.json({
        ok: true,
        kind,
        ngay,
        soDong: rows.length,
        missing: missRes.data.filter((r) => !String(r.cap1 ?? '').trim()),
        capList,
      });
    } else {
      const rows = parseTongHop(raw);
      if (!rows.length) return NextResponse.json({ error: 'Không đọc được dòng nào từ file tồn thực' }, { status: 400 });

      const allMaThuc = rows.map((r) => r.ma);
      const existingThuc: { ma_thuc: string }[] = [];
      for (let i = 0; i < allMaThuc.length; i += 500) {
        const chunk = allMaThuc.slice(i, i + 500);
        const { data, error } = await db.from('dm_thuc').select('ma_thuc').in('ma_thuc', chunk);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        existingThuc.push(...((data ?? []) as { ma_thuc: string }[]));
      }
      const existSetThuc = new Set(existingThuc.map((r) => r.ma_thuc));
      const toInsertThuc = rows.filter((r) => !existSetThuc.has(r.ma)).map((r) => ({ ma_thuc: r.ma, ten_thuc: r.ma }));
      for (let i = 0; i < toInsertThuc.length; i += 500) {
        const { error } = await db.from('dm_thuc').insert(toInsertThuc.slice(i, i + 500));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Chỉ xóa tồn thực cũ của ngày này — KHÔNG xóa hoa_don_xuat vì hóa đơn trừ vào tồn thuế
      const delTon = await db.from('ton_thuc_ngay').delete().eq('ngay', ngay);
      if (delTon.error) return NextResponse.json({ error: delTon.error.message }, { status: 500 });

      const toIns = rows.map((r) => ({ ngay, ma_thuc: r.ma, sl_kha_dung: r.sl }));
      for (let i = 0; i < toIns.length; i += 1000) {
        const { error } = await db.from('ton_thuc_ngay').insert(toIns.slice(i, i + 1000));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const [missRes, capsRes] = await Promise.all([
        fetchAllRows<{ ma_thuc: string; ten_thuc: string; cap1: string | null; cap2: string | null }>((from, to) =>
          db.from('dm_thuc').select('ma_thuc,ten_thuc,cap1,cap2').or('cap1.is.null,cap1.eq.').range(from, to),
        ),
        fetchAllRows<{ cap1: string | null; cap2: string | null }>((from, to) =>
          db.from('dm_thue').select('cap1,cap2').range(from, to),
        ),
      ]);
      const capList = [...new Set(capsRes.data.flatMap((r) => [r.cap1, r.cap2]).filter(Boolean) as string[])].sort();
      return NextResponse.json({
        ok: true,
        kind,
        ngay,
        soDong: rows.length,
        missing: missRes.data.filter((r) => !String(r.cap1 ?? '').trim()),
        capList,
      });
    }
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Lỗi' }, { status: 500 });
  }
}
