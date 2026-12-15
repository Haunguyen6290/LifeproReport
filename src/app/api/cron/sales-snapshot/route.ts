import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireActivePerm, safeSecretEqual, todayVN } from '@/lib/api-auth';

// GET: Vercel Cron (Authorization: Bearer CRON_SECRET) hoặc admin chạy tay (?date=YYYY-MM-DD).
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET ?? '';
  const authHeader = req.headers.get('authorization') ?? '';
  const cronOk = !!(cronSecret && safeSecretEqual(authHeader, `Bearer ${cronSecret}`));

  if (!cronOk) {
    // Fail-closed trong production nếu thiếu hoặc sai CRON_SECRET — chỉ chấp nhận admin JWT hợp lệ
    const devVercelCron = process.env.NODE_ENV !== 'production' && !cronSecret && req.headers.get('x-vercel-cron') === '1';
    if (!devVercelCron) {
      const auth = await requireActivePerm(req, ['quan_ly_cai_dat', 'quan_ly_nguoi_dung']);
      if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const qp = req.nextUrl.searchParams.get('date');
  const asOf = qp && /^\d{4}-\d{2}-\d{2}$/.test(qp) ? qp : todayVN();

  try {
    const admin = createAdminClient() as any;
    const { data, error } = await admin.rpc('fn_refresh_sales_snapshots', { p_as_of: asOf });
    if (error) {
      const code = String((error as any).code ?? '');
      const msg = String((error as any).message ?? error);
      if (code === 'PGRST202' || code === '42883' || msg.includes('not find') || msg.includes('does not exist')) {
        return NextResponse.json({ ok: false, as_of: asOf, error: 'DB chưa chạy migration 0051_sales_cust_snapshots.sql — chạy trong Supabase SQL Editor rồi gọi lại.', code }, { status: 200 });
      }
      throw error;
    }
    return NextResponse.json({ ok: true, as_of: asOf, result: data });
  } catch (e: any) {
    return NextResponse.json({ ok: false, as_of: asOf, error: e?.message ?? 'Lỗi cron' }, { status: 500 });
  }
}
