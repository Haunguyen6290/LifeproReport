// Nén lại ảnh cũ trên Storage để giảm Egress. Mặc định chỉ chạy thử (không ghi); thêm --apply để ghi thật.
// Chạy: node --env-file=.env.local scripts/shrink-storage-images.mjs [--apply]
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const APPLY = process.argv.includes('--apply');
if (!URL_ || !KEY) { console.error('Thieu SUPABASE_URL / SERVICE_ROLE_KEY'); process.exit(1); }
const sb = createClient(URL_, KEY, { auth: { persistSession: false } });

const JOBS = [
  { bucket: 'avatars', main: 192, mainQ: 80, thumb: null },
  { bucket: 'attachments', main: 1200, mainQ: 78, thumb: 640 },
];

async function listAll(bucket, prefix = '') {
  const out = [];
  const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error) throw error;
  for (const it of data) {
    const p = prefix ? `${prefix}/${it.name}` : it.name;
    if (it.id === null) out.push(...(await listAll(bucket, p)));
    else out.push({ path: p, size: it.metadata?.size ?? 0 });
  }
  return out;
}

const opts = { contentType: 'image/jpeg', upsert: true, cacheControl: '31536000' };
let before = 0, after = 0;

for (const job of JOBS) {
  const files = (await listAll(job.bucket)).filter((f) => /\.jpe?g$/i.test(f.path) && !/_t\.jpg$/.test(f.path));
  console.log(`\n[${job.bucket}] ${files.length} anh jpg`);
  for (const f of files) {
    if (f.size && f.size < 60 * 1024 && job.thumb === null) { before += f.size; after += f.size; continue; }
    const { data: blob, error } = await sb.storage.from(job.bucket).download(f.path);
    if (error) { console.warn('  bo qua', f.path, error.message); continue; }
    const buf = Buffer.from(await blob.arrayBuffer());
    const main = await sharp(buf).rotate().resize(job.main, job.main, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: job.mainQ }).toBuffer();
    const useMain = main.length < buf.length;
    before += buf.length; after += useMain ? main.length : buf.length;
    console.log(`  ${f.path}: ${(buf.length / 1024).toFixed(0)}KB -> ${((useMain ? main : buf).length / 1024).toFixed(0)}KB`);
    if (!APPLY) continue;
    const up = await sb.storage.from(job.bucket).upload(f.path, useMain ? main : buf, opts);
    if (up.error) console.warn('  loi ghi', f.path, up.error.message);
    if (job.thumb) {
      const t = await sharp(buf).rotate().resize(job.thumb, job.thumb, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
      const tp = f.path.replace(/\.jpe?g$/i, '_t.jpg');
      const r = await sb.storage.from(job.bucket).upload(tp, t, opts);
      if (r.error) console.warn('  loi ghi thumb', tp, r.error.message);
    }
  }
}
console.log(`\nTong: ${(before / 1048576).toFixed(1)}MB -> ${(after / 1048576).toFixed(1)}MB ${APPLY ? '(DA GHI)' : '(chay thu, chua ghi)'}`);
