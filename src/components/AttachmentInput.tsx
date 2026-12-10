'use client';
import { useEffect, useState } from 'react';
import { uploadImage } from '@/lib/upload-image';
import { ThumbImg } from '@/components/ThumbImg';

type Uploaded = { storage_path: string; public_url: string };

export function AttachmentInput({ value, onChange, perRow }: { value: Uploaded[]; onChange: (v: Uploaded[]) => void; perRow?: number }) {
  const [previews, setPreviews] = useState<{ url: string; busy: boolean }[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    setPreviews(value.map((a) => ({ url: a.public_url, busy: false })));
  }, [value]);

  async function uploadFiles(files: FileList | File[]) {
    setErr('');
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    const next = [...value];
    const newPreviews: { url: string; busy: boolean }[] = [];
    for (const f of arr) {
      const idx = next.length;
      newPreviews.push({ url: URL.createObjectURL(f), busy: true });
      next.push({ storage_path: '', public_url: '' });
      onChange([...next]);
      setPreviews([...previews, ...newPreviews]);
      try {
        next[idx] = await uploadImage(f);
        onChange([...next]);
      } catch (e: any) {
        setErr('Upload thất bại: ' + (e?.message ?? ''));
      }
    }
    setPreviews(next.map((a) => ({ url: a.public_url, busy: false })));
  }

  function remove(i: number) {
    const next = value.filter((_, idx) => idx !== i);
    onChange(next);
    setPreviews(next.map((a) => ({ url: a.public_url, busy: false })));
  }

  return (
    <div className="shrink-0 self-center">
      <div className="flex flex-wrap justify-end gap-2" style={{ maxWidth: perRow ? `${perRow * 88 + (perRow - 1) * 8}px` : undefined }}>
        {previews.map((p, i) => (
          <div key={i} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md border border-slate-200">
            {p.url.startsWith('blob:') ? <img src={p.url} alt={`ảnh ${i + 1}`} className="h-full w-full object-cover" /> : <ThumbImg src={p.url} alt={`ảnh ${i + 1}`} className="h-full w-full object-cover" />}
            {p.busy && <div className="absolute inset-0 grid place-items-center bg-black/40 text-xs text-white">đang tải…</div>}
            <button type="button" onClick={() => remove(i)} aria-label="Xóa ảnh" className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white">×</button>
          </div>
        ))}
        <label className="grid h-20 w-20 shrink-0 cursor-pointer place-items-center rounded-md border-2 border-dashed border-[var(--color-muted)] text-xs text-slate-600 hover:border-[var(--color-primary)] hover:text-[#1e3a8a]">
          + Ảnh
          <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
        </label>
      </div>
      {err && <p className="mt-1 text-xs text-[var(--color-destructive)]">{err}</p>}
      <input
        className="hidden"
        onPaste={(e) => {
          const items = e.clipboardData?.items ?? [];
          const files: File[] = [];
          for (let i = 0; i < items.length; i++) if (items[i].kind === 'file') { const f = items[i].getAsFile(); if (f) files.push(f); }
          if (files.length) uploadFiles(files);
        }}
      />
    </div>
  );
}
