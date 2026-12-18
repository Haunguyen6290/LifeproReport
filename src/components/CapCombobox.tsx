'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { normText } from '@/lib/format';

type Props = {
  options: string[];
  value: string;
  onChange: (val: string) => void;
  onCreateNew?: (val: string) => Promise<string | void> | string | void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
};

/**
 * Ô chọn Mã Tham Chiếu kiểu "Gõ để tìm & chọn" (Searchable Combobox)
 * Render dropdown qua Portal (position: fixed) để không bao giờ bị cắt trong bảng overflow-auto,
 * tự lật lên trên nếu sát đáy màn hình, và hỗ trợ tạo nhanh mã mới vào Danh mục.
 */
export function CapCombobox({
  options,
  value,
  onChange,
  onCreateNew,
  placeholder = 'Gõ tìm hoặc tạo mã…',
  disabled = false,
  className = '',
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hi, setHi] = useState(0);
  const [creating, setCreating] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; flipUp: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const creatingRef = useRef(false);

  function updatePos() {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dropH = 230;
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < dropH && rect.top > dropH;
    const width = Math.max(rect.width, 210);
    const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8));
    setPos({
      top: flipUp ? rect.top - 4 : rect.bottom + 4,
      left,
      width,
      flipUp,
    });
  }

  useEffect(() => {
    if (!open) return;
    updatePos();
    const onScrollOrResize = () => updatePos();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const trimmed = query.trim();
  const qNorm = normText(trimmed);

  const filtered = useMemo(() => {
    if (!qNorm) return options.slice(0, 60);
    return options
      .filter((o) => normText(o).includes(qNorm) || o.toLowerCase().includes(trimmed.toLowerCase()))
      .slice(0, 60);
  }, [options, qNorm, trimmed]);

  const exactExists = useMemo(() => {
    if (!trimmed) return true;
    const u = trimmed.toUpperCase();
    return options.some((o) => o.trim().toUpperCase() === u);
  }, [options, trimmed]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setQuery('');
    setHi(0);
  }

  async function handleCreate() {
    if (!trimmed || creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    try {
      const created = onCreateNew ? await onCreateNew(trimmed) : trimmed;
      pick(typeof created === 'string' && created ? created : trimmed);
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }

  const dropdown = open && !disabled && pos && typeof document !== 'undefined'
    ? createPortal(
        <div
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: pos.width,
            transform: pos.flipUp ? 'translateY(-100%)' : undefined,
          }}
          className="z-[9999] max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
        >
          {filtered.length === 0 && !trimmed && (
            <div className="px-2.5 py-1.5 text-[11px] text-slate-400">Chưa có Mã Tham Chiếu — gõ để tạo mới</div>
          )}
          {filtered.map((opt, idx) => (
            <button
              key={opt}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); pick(opt); }}
              className={`block w-full truncate px-2.5 py-1.5 text-left font-mono text-xs ${
                idx === hi ? 'bg-sky-100 text-[#0f2a4a]' : 'hover:bg-sky-50 text-slate-700'
              } ${opt.trim().toUpperCase() === value.trim().toUpperCase() ? 'font-bold text-[#1e3a8a]' : ''}`}
            >
              {opt}
            </button>
          ))}
          {trimmed && !exactExists && (
            <button
              type="button"
              disabled={creating}
              onMouseDown={(e) => { e.preventDefault(); handleCreate(); }}
              className="mt-0.5 block w-full border-t border-slate-100 bg-emerald-50/80 px-2.5 py-1.5 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              {creating ? 'Đang thêm…' : `+ Thêm mới "${trimmed}" vào danh mục`}
            </button>
          )}
        </div>,
        document.body,
      )
    : null;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          disabled={disabled || creating}
          value={open ? query : value}
          placeholder={open && value ? value : placeholder}
          onFocus={() => { setOpen(true); setQuery(''); setHi(0); }}
          onBlur={() => { setOpen(false); setQuery(''); setHi(0); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setHi(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { setOpen(false); setQuery(''); inputRef.current?.blur(); }
            else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setHi((h) => Math.min(h + 1, Math.max(0, filtered.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHi((h) => Math.max(0, h - 1));
            } else if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (trimmed && !exactExists && filtered.length === 0) {
                handleCreate();
              } else if (filtered[hi]) {
                pick(filtered[hi]);
              } else if (trimmed && !exactExists) {
                handleCreate();
              }
            }
          }}
          className="w-full rounded border border-slate-200 bg-white px-2 py-1 pr-6 text-xs font-mono outline-none focus:border-[#1e3a8a] disabled:bg-slate-50 disabled:opacity-60"
        />
        {value && !open && !disabled && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="Xóa chọn"
            className="absolute right-1.5 text-xs text-slate-400 hover:text-red-600"
          >
            ×
          </button>
        )}
      </div>
      {dropdown}
    </div>
  );
}
