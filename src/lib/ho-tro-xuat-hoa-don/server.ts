import { NextRequest } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';

const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export function getInvoiceAdmin(): SupabaseClient {
  return createAdminClient();
}

export function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

export function isValidIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export type InvoiceKho = 'HN' | 'HCM';
export type InvoiceKhoFilter = InvoiceKho | 'ALL';

export function parseKho(raw: unknown, allowAll = false): InvoiceKhoFilter | null {
  const v = String(raw ?? '').trim().toUpperCase();
  if (!v) return 'HN';
  if (v === 'HN' || v === 'HCM') return v;
  if (allowAll && v === 'ALL') return 'ALL';
  return null;
}

export function khoLabel(kho: string): string {
  const k = String(kho || 'HN').toUpperCase();
  if (k === 'HCM') return 'TP.HCM (HCM)';
  if (k === 'ALL') return 'Gộp chung (HN + HCM)';
  return 'Hà Nội (HN)';
}

export async function checkInvoicePerm(req: NextRequest): Promise<{ ok: boolean; userId?: string; perms?: string[] }> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '').trim();
  if (!token) return { ok: false };
  const anon = createClient(SUPA_URL, ANON, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: u } = await anon.auth.getUser(token);
  if (!u?.user) return { ok: false };
  const { data: prof } = await getInvoiceAdmin()
    .from('profiles')
    .select('status, roles!inner(permissions)')
    .eq('id', u.user.id)
    .single();
  const status = (prof as { status?: string | null } | null)?.status;
  if (status && status !== 'ACTIVE') return { ok: false };
  const rawRoles = (prof as { roles?: { permissions?: string[] } | { permissions?: string[] }[] } | null)?.roles;
  const roleObj = Array.isArray(rawRoles) ? rawRoles[0] : rawRoles;
  const perms = (roleObj?.permissions ?? []) as string[];
  const ok = perms.includes('quan_ly_cai_dat') || perms.includes('ke_toan') || perms.includes('xem_tai_chinh');
  return { ok, userId: u.user.id, perms };
}

/**
 * Fetch all rows from a PostgREST query using .range() to avoid the 1,000-row silent truncation cap.
 */
export async function fetchAllRows<T = Record<string, unknown>>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  step = 1000,
  maxRows = 50000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  let from = 0;
  while (from < maxRows) {
    const { data, error } = await buildQuery(from, from + step - 1);
    if (error) return { data: [], error };
    const chunk = data ?? [];
    out.push(...chunk);
    if (chunk.length < step) break;
    from += step;
  }
  return { data: out, error: null };
}
