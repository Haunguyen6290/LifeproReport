import { NextRequest, NextResponse } from 'next/server';
import { fetchAllPaged, requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

/** POST { ngayMoc: 'YYYY-MM-DD' } — dồn số dư gốc đến ngày mốc (nguyên tử qua RPC). */
export async function POST(req: NextRequest) {
  const auth = await requireActivePerm(req, ['quan_ly_cai_dat']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });

  const { ngayMoc } = await req.json().catch(() => ({}));
  if (!ngayMoc || !/^\d{4}-\d{2}-\d{2}$/.test(ngayMoc)) {
    return NextResponse.json({ error: 'Ngày mốc không hợp lệ (YYYY-MM-DD)' }, { status: 400 });
  }

  const d = createAdminClient();
  const { data: rpcData, error: rpcErr } = await (d as any).rpc('rebase_debt', { p_new_base: ngayMoc });
  if (!rpcErr && rpcData) {
    return NextResponse.json({ ok: true, soKhach: (rpcData as any).so_khach ?? (rpcData as any).soKhach ?? 0, ngayMoc });
  }
  if (rpcErr) {
    const missing = String(rpcErr.code) === 'PGRST202' || String(rpcErr.code) === '42883' || rpcErr.message?.includes('does not exist');
    if (!missing) return NextResponse.json({ error: rpcErr.message }, { status: 500 });
  }

  // Fallback phân trang đầy đủ (chỉ dùng nếu RPC chưa tồn tại)
  const { data: s } = await d.from('settings').select('value').eq('key', 'DEBT_BASE_DATE').maybeSingle();
  const oldBase = (s as { value?: string } | null)?.value ?? '2026-01-01';
  if (ngayMoc <= oldBase) return NextResponse.json({ error: `Ngày mốc mới phải sau mốc hiện tại (${oldBase})` }, { status: 400 });

  const [baseRes, psRes] = await Promise.all([
    fetchAllPaged<{ ma_kh: string; ten_kh: string; du_no: number }>((from, to) =>
      d.from('customer_base_balance').select('ma_kh, ten_kh, du_no').order('ma_kh').range(from, to),
    ),
    fetchAllPaged<{ ma_kh: string; ten_kh: string; so_no: number; so_co: number }>((from, to) =>
      d.from('receivable_rows').select('ma_kh, ten_kh, so_no, so_co').gte('ngay', oldBase).lt('ngay', ngayMoc).order('id').range(from, to),
    ),
  ]);
  if (baseRes.error) return NextResponse.json({ error: baseRes.error.message }, { status: 500 });
  if (psRes.error) return NextResponse.json({ error: psRes.error.message }, { status: 500 });

  const byKh = new Map<string, number>();
  const tenByKh = new Map<string, string>();
  for (const r of psRes.data) {
    byKh.set(r.ma_kh, (byKh.get(r.ma_kh) ?? 0) + Number(r.so_no || 0) - Number(r.so_co || 0));
    if (r.ten_kh && !tenByKh.has(r.ma_kh)) tenByKh.set(r.ma_kh, r.ten_kh);
  }

  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const upserts = baseRes.data.map((b) => {
    seen.add(b.ma_kh);
    return {
      ma_kh: b.ma_kh,
      ten_kh: b.ten_kh,
      du_no: Number(b.du_no || 0) + (byKh.get(b.ma_kh) ?? 0),
      ngay_moc: ngayMoc,
      updated_at: nowIso,
    };
  });
  for (const [ma, nu] of byKh) {
    if (!seen.has(ma)) {
      upserts.push({ ma_kh: ma, ten_kh: tenByKh.get(ma) ?? '', du_no: nu, ngay_moc: ngayMoc, updated_at: nowIso });
    }
  }

  const CHUNK = 2000;
  for (let i = 0; i < upserts.length; i += CHUNK) {
    const { error } = await d.from('customer_base_balance').upsert(upserts.slice(i, i + CHUNK), { onConflict: 'ma_kh' });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const { error: setErr } = await d.from('settings').upsert({ key: 'DEBT_BASE_DATE', value: ngayMoc }, { onConflict: 'key' });
  if (setErr) return NextResponse.json({ error: setErr.message }, { status: 500 });
  return NextResponse.json({ ok: true, soKhach: upserts.length, ngayMoc });
}
