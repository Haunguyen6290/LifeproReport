import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { checkInvoicePerm, fetchAllRows, getInvoiceAdmin, isValidIsoDate, todayVN } from '@/lib/ho-tro-xuat-hoa-don/server';

// Tong hop: A(1)=ma_thuc, L(12)=sl_kha_dung ; TK: B(2)=ma_thue, C3=ten, D4=sl, F6=gia, G7=vat
function parseTongHop(raw: unknown[][]): { ma: string; ten: string; sl: number }[] {
  const byMa = new Map<string, { ma: string; ten: string; sl: number }>();
  for (let r = 0; r < raw.length; r++) {
    const row = raw[r] as any[];
    if (!row || r < 7) continue;
    const a = row[0] != null ? String(row[0]).replace(/^'/, '').trim() : '';
    if (!a || a === 'Mã số' || a === '1' || a === 'LIFE PRO' || a.toLowerCase().includes('tổng')) continue;
    const ten = row[1] != null ? String(row[1]).replace(/^'/, '').trim() : a;
    const slRaw = row[11]; // L = index 11
    const sl = slRaw == null || slRaw === '' ? 0 : Number(String(slRaw).replace(/,/g, ''));
    const slNum = isNaN(sl) ? 0 : sl;
    const key = a.toUpperCase();
    const prev = byMa.get(key);
    if (prev) {
      prev.sl += slNum;
      if (ten && prev.ten === prev.ma) prev.ten = ten;
    } else {
      byMa.set(key, { ma: a, ten: ten || a, sl: slNum });
    }
  }
  return [...byMa.values()];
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
    const key = b.toUpperCase();
    const prev = byMa.get(key);
    if (prev) {
      prev.sl += slNum;
      if (ten) prev.ten = ten;
      if (giaNum > 0) prev.gia = giaNum;
    } else {
      byMa.set(key, { ma: b, ten, sl: slNum, gia: giaNum, vat: vatNorm });
    }
  }
  return [...byMa.values()];
}

type DmThueRow = { ma_thue: string; ten_thue: string | null; cap1: string | null; cap2: string | null };
type DmThucRow = { ma_thuc: string; ten_thuc: string | null; cap1: string | null; cap2: string | null };
type CapAssign = { cap1?: string; cap2?: string };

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
    const mode = String(form.get('mode') ?? 'commit').trim(); // 'preview' | 'commit'
    const ngay = String(form.get('ngay') ?? todayVN()).trim();

    if (!file) return NextResponse.json({ error: 'Chưa có file' }, { status: 400 });
    if (!['thue', 'thuc'].includes(kind)) return NextResponse.json({ error: 'kind phải là thue/thuc' }, { status: 400 });
    if (!['preview', 'commit'].includes(mode)) return NextResponse.json({ error: 'mode phải là preview/commit' }, { status: 400 });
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

    // Đọc capAssigns từ UI (nếu mode === 'commit')
    const capAssignMap = new Map<string, { cap1: string; cap2: string }>();
    try {
      const rawAssign = form.get('capAssigns');
      if (rawAssign) {
        const obj = JSON.parse(String(rawAssign)) as Record<string, CapAssign>;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          for (const [k, v] of Object.entries(obj)) {
            const c1 = String(v?.cap1 ?? '').trim();
            const c2 = String(v?.cap2 ?? '').trim();
            if (k.trim() && (c1 || c2)) {
              capAssignMap.set(k.trim().toUpperCase(), { cap1: c1, cap2: c2 });
            }
          }
        }
      }
    } catch { /* bỏ qua nếu JSON lỗi */ }

    const db = getInvoiceAdmin();

    // Tải toàn bộ DM Thuế, DM Thực & DM Mã Tham Chiếu (dm_cap)
    const [dmThueRes, dmThucRes, dmCapRes] = await Promise.all([
      fetchAllRows<DmThueRow>((from, to) =>
        db.from('dm_thue').select('ma_thue,ten_thue,cap1,cap2').range(from, to),
      ),
      fetchAllRows<DmThucRow>((from, to) =>
        db.from('dm_thuc').select('ma_thuc,ten_thuc,cap1,cap2').range(from, to),
      ),
      fetchAllRows<{ loai: number; ma: string }>((from, to) =>
        db.from('dm_cap').select('loai,ma').order('ma').range(from, to),
      ),
    ]);
    if (dmThueRes.error) return NextResponse.json({ error: dmThueRes.error.message }, { status: 500 });
    if (dmThucRes.error) return NextResponse.json({ error: dmThucRes.error.message }, { status: 500 });

    const dmCapRows = dmCapRes.error ? [] : dmCapRes.data;
    const cap1Set = new Map<string, string>();
    const cap2Set = new Map<string, string>();
    for (const r of dmCapRows) {
      const v = String(r.ma ?? '').trim();
      if (!v) continue;
      if (Number(r.loai) === 1 && !cap1Set.has(v.toUpperCase())) cap1Set.set(v.toUpperCase(), v);
      if (Number(r.loai) === 2 && !cap2Set.has(v.toUpperCase())) cap2Set.set(v.toUpperCase(), v);
    }
    for (const r of [...dmThueRes.data, ...dmThucRes.data]) {
      const c1 = String(r.cap1 ?? '').trim();
      const c2 = String(r.cap2 ?? '').trim();
      if (c1 && !cap1Set.has(c1.toUpperCase())) cap1Set.set(c1.toUpperCase(), c1);
      if (c2 && !cap2Set.has(c2.toUpperCase())) cap2Set.set(c2.toUpperCase(), c2);
    }
    const cap1List = [...cap1Set.values()].sort();
    const cap2List = [...cap2Set.values()].sort();
    const capList = [...new Set([...cap1List, ...cap2List])].sort();

    async function persistNewCaps() {
      if (capAssignMap.size === 0) return;
      const toAdd: { loai: 1 | 2; ma: string }[] = [];
      const seen1 = new Set(dmCapRows.filter((r) => Number(r.loai) === 1).map((r) => r.ma.trim().toUpperCase()));
      const seen2 = new Set(dmCapRows.filter((r) => Number(r.loai) === 2).map((r) => r.ma.trim().toUpperCase()));
      for (const v of capAssignMap.values()) {
        if (v.cap1 && !seen1.has(v.cap1.toUpperCase())) {
          seen1.add(v.cap1.toUpperCase());
          toAdd.push({ loai: 1, ma: v.cap1 });
        }
        if (v.cap2 && !seen2.has(v.cap2.toUpperCase())) {
          seen2.add(v.cap2.toUpperCase());
          toAdd.push({ loai: 2, ma: v.cap2 });
        }
      }
      // Chèn từng mã để 1 mã trùng (23505) không làm hủy cả batch
      for (const item of toAdd) {
        const { error } = await db.from('dm_cap').insert(item);
        if (error && String((error as any).code) !== '23505') {
          console.error('persistNewCaps error:', error.message);
        }
      }
    }

    if (kind === 'thue') {
      const parsed = parseTK(raw);
      if (!parsed.length) return NextResponse.json({ error: 'Không đọc được dòng nào từ file tồn thuế' }, { status: 400 });

      const existMap = new Map<string, DmThueRow>();
      for (const r of dmThueRes.data) existMap.set(r.ma_thue.trim().toUpperCase(), r);

      // Chuẩn hóa mã trùng hoa/thường về đúng mã gốc trong DB
      const rows = parsed.map((r) => {
        const ex = existMap.get(r.ma.toUpperCase());
        return ex ? { ...r, ma: ex.ma_thue } : r;
      });

      const otherCapSet = new Set(
        dmThucRes.data.map((r) => String(r.cap1 ?? '').trim().toUpperCase()).filter(Boolean),
      );

      // Phân loại mã mới & mã thiếu cap1 TRONG FILE NÀY + kiểm tra chéo cap1 với DM Thực
      const needCap: { ma: string; ten: string; sl: number; cap1: string; cap2: string; isNew: boolean }[] = [];
      const unmatchedMap = new Map<string, { cap1: string; count: number; totalSl: number; sampleMa: string }>();
      let newCount = 0;
      let missingCapCount = 0;

      for (const r of rows) {
        const ex = existMap.get(r.ma.toUpperCase());
        if (!ex) {
          newCount++;
          needCap.push({ ma: r.ma, ten: r.ten, sl: r.sl, cap1: '', cap2: '', isNew: true });
        } else {
          const c1 = String(ex.cap1 ?? '').trim();
          const c2 = String(ex.cap2 ?? '').trim();
          if (!c1) {
            missingCapCount++;
            needCap.push({ ma: r.ma, ten: r.ten || String(ex.ten_thue ?? ''), sl: r.sl, cap1: '', cap2: c2, isNew: false });
          } else if (!otherCapSet.has(c1.toUpperCase())) {
            const key = c1.toUpperCase();
            const cur = unmatchedMap.get(key);
            if (cur) { cur.count++; cur.totalSl += r.sl; }
            else unmatchedMap.set(key, { cap1: c1, count: 1, totalSl: r.sl, sampleMa: r.ma });
          }
        }
      }

      // Đưa các mã có SL > 0 và mã mới lên đầu để kế toán xử lý nhanh
      needCap.sort((a, b) => (b.sl > 0 ? 1 : 0) - (a.sl > 0 ? 1 : 0) || (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || b.sl - a.sl);
      const allUnmatched = [...unmatchedMap.values()].sort((a, b) => b.totalSl - a.totalSl);

      if (mode === 'preview') {
        const { count: existingInvoicesCount } = await db
          .from('hoa_don_xuat')
          .select('id', { count: 'exact', head: true })
          .eq('ngay', ngay);
        return NextResponse.json({
          ok: true,
          preview: true,
          kind,
          ngay,
          soDong: rows.length,
          newCount,
          missingCapCount,
          needCap,
          unmatchedCaps: allUnmatched.slice(0, 50),
          unmatchedCapsTotal: allUnmatched.length,
          capList,
          cap1List,
          cap2List,
          existingInvoicesCount: existingInvoicesCount ?? 0,
        });
      }

      // ===== COMMIT TỒN THUẾ =====
      await persistNewCaps();
      let assignedCount = 0;
      const toInsertThue = rows
        .filter((r) => !existMap.has(r.ma.toUpperCase()))
        .map((r) => {
          const assign = capAssignMap.get(r.ma.toUpperCase());
          if (assign?.cap1) assignedCount++;
          return {
            ma_thue: r.ma,
            ten_thue: r.ten,
            gia_chua_vat: r.gia,
            vat: r.vat,
            ...(assign?.cap1 ? { cap1: assign.cap1 } : {}),
            ...(assign?.cap2 ? { cap2: assign.cap2 } : {}),
          };
        });
      for (let i = 0; i < toInsertThue.length; i += 500) {
        const { error } = await db.from('dm_thue').insert(toInsertThue.slice(i, i + 500));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Cập nhật mã đã có: tách 2 nhóm (có gán cap mới vs giữ nguyên cap cũ), KHÔNG ghi đè mất cap1/cap2 hoặc tên cũ
      const nowIso = new Date().toISOString();
      const existingNoCap: any[] = [];
      const existingWithCap: any[] = [];
      for (const r of rows) {
        const ex = existMap.get(r.ma.toUpperCase());
        if (!ex) continue;
        const tenSafe = r.ten || String(ex.ten_thue ?? '') || r.ma;
        const oldC1 = String(ex.cap1 ?? '').trim();
        const oldC2 = String(ex.cap2 ?? '').trim();
        const assign = capAssignMap.get(r.ma.toUpperCase());
        if (assign && (assign.cap1 || assign.cap2)) {
          if (!oldC1 && assign.cap1) assignedCount++;
          existingWithCap.push({
            ma_thue: r.ma,
            ten_thue: tenSafe,
            gia_chua_vat: r.gia,
            vat: r.vat,
            cap1: assign.cap1 || oldC1,
            cap2: assign.cap2 || oldC2,
            updated_at: nowIso,
          });
        } else {
          existingNoCap.push({
            ma_thue: r.ma,
            ten_thue: tenSafe,
            gia_chua_vat: r.gia,
            vat: r.vat,
            updated_at: nowIso,
          });
        }
      }
      for (let i = 0; i < existingNoCap.length; i += 500) {
        const { error } = await db.from('dm_thue').upsert(existingNoCap.slice(i, i + 500), { onConflict: 'ma_thue' });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }
      for (let i = 0; i < existingWithCap.length; i += 500) {
        const { error } = await db.from('dm_thue').upsert(existingWithCap.slice(i, i + 500), { onConflict: 'ma_thue' });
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

      const remainingMissingCount = Math.max(0, needCap.length - assignedCount);
      return NextResponse.json({
        ok: true,
        preview: false,
        kind,
        ngay,
        soDong: rows.length,
        newCount,
        assignedCount,
        remainingMissingCount,
        missing: [],
        capList,
      });
    } else {
      const parsed = parseTongHop(raw);
      if (!parsed.length) return NextResponse.json({ error: 'Không đọc được dòng nào từ file tồn thực' }, { status: 400 });

      const existMap = new Map<string, DmThucRow>();
      for (const r of dmThucRes.data) existMap.set(r.ma_thuc.trim().toUpperCase(), r);

      const rows = parsed.map((r) => {
        const ex = existMap.get(r.ma.toUpperCase());
        return ex ? { ...r, ma: ex.ma_thuc } : r;
      });

      const otherCapSet = new Set(
        dmThueRes.data.map((r) => String(r.cap1 ?? '').trim().toUpperCase()).filter(Boolean),
      );

      const needCap: { ma: string; ten: string; sl: number; cap1: string; cap2: string; isNew: boolean }[] = [];
      const unmatchedMap = new Map<string, { cap1: string; count: number; totalSl: number; sampleMa: string }>();
      let newCount = 0;
      let missingCapCount = 0;

      for (const r of rows) {
        const ex = existMap.get(r.ma.toUpperCase());
        if (!ex) {
          newCount++;
          needCap.push({ ma: r.ma, ten: r.ten, sl: r.sl, cap1: '', cap2: '', isNew: true });
        } else {
          const c1 = String(ex.cap1 ?? '').trim();
          const c2 = String(ex.cap2 ?? '').trim();
          if (!c1) {
            missingCapCount++;
            needCap.push({ ma: r.ma, ten: String(ex.ten_thuc ?? '') || r.ten, sl: r.sl, cap1: '', cap2: c2, isNew: false });
          } else if (!otherCapSet.has(c1.toUpperCase())) {
            const key = c1.toUpperCase();
            const cur = unmatchedMap.get(key);
            if (cur) { cur.count++; cur.totalSl += r.sl; }
            else unmatchedMap.set(key, { cap1: c1, count: 1, totalSl: r.sl, sampleMa: r.ma });
          }
        }
      }

      needCap.sort((a, b) => (b.sl > 0 ? 1 : 0) - (a.sl > 0 ? 1 : 0) || (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0) || b.sl - a.sl);
      const allUnmatched = [...unmatchedMap.values()].sort((a, b) => b.totalSl - a.totalSl);

      if (mode === 'preview') {
        return NextResponse.json({
          ok: true,
          preview: true,
          kind,
          ngay,
          soDong: rows.length,
          newCount,
          missingCapCount,
          needCap,
          unmatchedCaps: allUnmatched.slice(0, 50),
          unmatchedCapsTotal: allUnmatched.length,
          capList,
          cap1List,
          cap2List,
          existingInvoicesCount: 0,
        });
      }

      // ===== COMMIT TỒN THỰC =====
      await persistNewCaps();
      let assignedCount = 0;
      const toInsertThuc = rows
        .filter((r) => !existMap.has(r.ma.toUpperCase()))
        .map((r) => {
          const assign = capAssignMap.get(r.ma.toUpperCase());
          if (assign?.cap1) assignedCount++;
          return {
            ma_thuc: r.ma,
            ten_thuc: r.ten || r.ma,
            ...(assign?.cap1 ? { cap1: assign.cap1 } : {}),
            ...(assign?.cap2 ? { cap2: assign.cap2 } : {}),
          };
        });
      for (let i = 0; i < toInsertThuc.length; i += 500) {
        const { error } = await db.from('dm_thuc').insert(toInsertThuc.slice(i, i + 500));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Cập nhật cap1/cap2 cho các mã thực đã có nếu user vừa gán trên màn hình preview (merge không ghi đè mất cap cũ)
      const nowIso = new Date().toISOString();
      const thucCapUpdates: any[] = [];
      for (const r of rows) {
        const ex = existMap.get(r.ma.toUpperCase());
        if (!ex) continue;
        const oldC1 = String(ex.cap1 ?? '').trim();
        const oldC2 = String(ex.cap2 ?? '').trim();
        const assign = capAssignMap.get(r.ma.toUpperCase());
        if (assign && (assign.cap1 || assign.cap2)) {
          if (!oldC1 && assign.cap1) assignedCount++;
          thucCapUpdates.push({
            ma_thuc: r.ma,
            ten_thuc: String(ex.ten_thuc ?? '') || r.ten || r.ma,
            cap1: assign.cap1 || oldC1,
            cap2: assign.cap2 || oldC2,
            updated_at: nowIso,
          });
        }
      }
      for (let i = 0; i < thucCapUpdates.length; i += 500) {
        const { error } = await db.from('dm_thuc').upsert(thucCapUpdates.slice(i, i + 500), { onConflict: 'ma_thuc' });
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      // Chỉ xóa tồn thực cũ của ngày này — KHÔNG xóa hoa_don_xuat
      const delTon = await db.from('ton_thuc_ngay').delete().eq('ngay', ngay);
      if (delTon.error) return NextResponse.json({ error: delTon.error.message }, { status: 500 });

      const toIns = rows.map((r) => ({ ngay, ma_thuc: r.ma, sl_kha_dung: r.sl }));
      for (let i = 0; i < toIns.length; i += 1000) {
        const { error } = await db.from('ton_thuc_ngay').insert(toIns.slice(i, i + 1000));
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const remainingMissingCount = Math.max(0, needCap.length - assignedCount);
      return NextResponse.json({
        ok: true,
        preview: false,
        kind,
        ngay,
        soDong: rows.length,
        newCount,
        assignedCount,
        remainingMissingCount,
        missing: [],
        capList,
      });
    }
  } catch (e: unknown) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Lỗi' }, { status: 500 });
  }
}
