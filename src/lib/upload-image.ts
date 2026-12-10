import { supabase } from '@/lib/supabase/client';
import { CACHE_1Y, thumbPath } from '@/lib/image-urls';

async function resizeJpeg(img: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', quality));
}

/** Nén + upload 1 ảnh (kèm bản thu nhỏ _t) lên bucket, trả về {storage_path, public_url}. Dùng chung cho chọn file lẫn dán (paste). */
export async function uploadImage(file: File, bucket = 'attachments'): Promise<{ storage_path: string; public_url: string }> {
  const img = await createImageBitmap(file);
  const [blob, thumb] = await Promise.all([resizeJpeg(img, 1200, 0.78), resizeJpeg(img, 640, 0.7)]);
  const path = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
  const opts = { contentType: 'image/jpeg', upsert: true, cacheControl: CACHE_1Y };
  const { error } = await supabase.storage.from(bucket).upload(path, blob, opts);
  if (error) throw error;
  await supabase.storage.from(bucket).upload(thumbPath(path), thumb, opts);
  const public_url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  return { storage_path: path, public_url };
}

/** Lấy các file ảnh từ sự kiện paste (Ctrl+V). */
export function imagesFromPaste(e: React.ClipboardEvent): File[] {
  const items = e.clipboardData?.items ?? [];
  const files: File[] = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile();
      if (f) files.push(f);
    }
  }
  return files;
}
