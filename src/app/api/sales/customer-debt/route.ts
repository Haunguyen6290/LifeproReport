import { NextRequest, NextResponse } from 'next/server';
import { normMa } from '@/lib/norm-ma';
import { requireActivePerm } from '@/lib/api-auth';
import { createAdminClient } from '@/lib/supabase/admin';

// GET ?ma_norm=abc — công nợ hiện tại 1 khách = dư đầu kỳ + lũy kế (Nợ − Có).
export async function GET(req: NextRequest) {
  const auth = await requireActivePerm(req, ['bao_cao_ban_hang', 'xem_tai_chinh', 'quan_ly_cai_dat', 'ke_toan']);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Không có quyền' }, { status: auth.status ?? 403 });
  const ma = normMa(String(req.nextUrl.searchParams.get('ma_norm') ?? ''));
  if (!ma) return NextResponse.json({ data: null });
  const den = String(req.nextUrl.searchParams.get('den') ?? '');
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(den);
  try {
    const admin = createAdminClient();
    const { data, error } = asOf
      ? await (admin as any).rpc('fn_customer_debt_as_of', { p_ma_norm: ma, p_den: den })
      : await (admin as any).rpc('fn_customer_debt', { p_ma_norm: ma });
    if (error) {
      const msg = String((error as any).message ?? '');
      if (msg.includes('not find') || String((error as any).code) === 'PGRST202' || String((error as any).code) === '42883') {
        return NextResponse.json({ data: null });
      }
      throw error;
    }
    return NextResponse.json({ data: data ?? null });
  } catch (e: any) {
    return NextResponse.json({ data: null, error: e?.message ?? 'loi' });
  }
}
