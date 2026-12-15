import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';

const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export type AuthResult = {
  ok: boolean;
  userId?: string;
  perms: string[];
  status?: number;
  error?: string;
};

/**
 * Xác thực Bearer JWT + kiểm tra profiles.status === 'ACTIVE' + kiểm tra ít nhất 1 quyền trong requiredPerms.
 * Nếu requiredPerms rỗng: chỉ yêu cầu user đã đăng nhập và đang ACTIVE.
 */
export async function requireActivePerm(
  req: NextRequest,
  requiredPerms: string[] = [],
): Promise<AuthResult> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '').trim();
  if (!token) return { ok: false, perms: [], status: 401, error: 'Chưa đăng nhập' };

  const anon = createClient(SUPA_URL, ANON, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: u } = await anon.auth.getUser(token);
  if (!u?.user) return { ok: false, perms: [], status: 401, error: 'Phiên đăng nhập không hợp lệ' };

  const { data: prof } = await createAdminClient()
    .from('profiles')
    .select('status, roles!inner(permissions)')
    .eq('id', u.user.id)
    .single();

  if (!prof) return { ok: false, perms: [], status: 403, error: 'Không tìm thấy hồ sơ người dùng' };
  const statusVal = (prof as { status?: string | null }).status;
  if (statusVal && statusVal !== 'ACTIVE') {
    return { ok: false, perms: [], status: 403, error: 'Tài khoản đã bị khóa' };
  }

  const rawRoles = (prof as { roles?: { permissions?: string[] } | { permissions?: string[] }[] }).roles;
  const roleObj = Array.isArray(rawRoles) ? rawRoles[0] : rawRoles;
  const perms = (roleObj?.permissions ?? []) as string[];

  if (requiredPerms.length > 0 && !requiredPerms.some((p) => perms.includes(p))) {
    return { ok: false, userId: u.user.id, perms, status: 403, error: 'Không có quyền' };
  }

  return { ok: true, userId: u.user.id, perms };
}

/**
 * So sánh secret an toàn (constant-time) chống timing attack.
 */
export function safeSecretEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Phân trang PostgREST vượt giới hạn mặc định 1.000 dòng.
 */
export async function fetchAllPaged<T = Record<string, unknown>>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  step = 1000,
  maxRows = 100000,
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

export function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}
