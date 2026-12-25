'use client';
import { useEffect, useRef, useState } from 'react';
import { formatDateTyping, isoToVn, parseSmartDate, vnToIso } from '@/lib/dateParse';

export function DateInput({
  value,
  onChange,
  className,
  wrapperClassName,
  style,
  disabled,
  required,
  min,
  max,
  placeholder = 'dd/mm/yyyy',
  title,
  ariaLabel,
  fullWidth,
}: {
  value: string | null | undefined;
  onChange: (iso: string) => void;
  className?: string;
  wrapperClassName?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  fullWidth?: boolean;
}) {
  const [text, setText] = useState(() => isoToVn(value));
  const typing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const nativeRef = useRef<HTMLInputElement>(null);
  const selectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!typing.current) setText(isoToVn(value));
  }, [value]);

  useEffect(() => {
    return () => {
      if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
    };
  }, []);

  const isFullWidth = fullWidth ?? /\bw-full\b/.test(className ?? '');

  function isWithinBounds(iso: string): boolean {
    if (min && iso < min) return false;
    if (max && iso > max) return false;
    return true;
  }

  function commitSmart(): boolean {
    const trimmed = text.trim();
    if (!trimmed) {
      if (value) onChange('');
      setText('');
      return trimmed !== text;
    }
    const iso = parseSmartDate(trimmed);
    if (iso && isWithinBounds(iso)) {
      const formatted = isoToVn(iso);
      const changed = formatted !== text || iso !== (value ?? '');
      setText(formatted);
      if (iso !== (value ?? '')) onChange(iso);
      return changed;
    }
    const prev = isoToVn(value);
    const changed = prev !== text;
    setText(prev);
    return changed;
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const el = e.target;
    const raw = el.value;
    const cursor = el.selectionStart ?? raw.length;
    const atEnd = cursor >= raw.length;

    const next = formatDateTyping(raw);
    setText(next);

    if (!atEnd) {
      // Giữ vị trí con trỏ theo số chữ số đứng trước khi sửa ở giữa chuỗi
      const digitsBefore = raw.slice(0, cursor).replace(/\D+/g, '').length;
      let pos = 0;
      let seen = 0;
      for (let i = 0; i < next.length; i++) {
        if (/\d/.test(next[i])) seen++;
        pos = i + 1;
        if (seen >= digitsBefore) break;
      }
      if (digitsBefore === 0) pos = 0;
      requestAnimationFrame(() => {
        try {
          el.setSelectionRange(pos, pos);
        } catch {}
      });
    }

    // Không bắn onChange('') giữa lúc đang gõ (tránh gọi API rỗng khi người dùng bấm Backspace để gõ ngày mới)
    if (next === '') return;
    const iso = vnToIso(next);
    if (iso && isWithinBounds(iso)) onChange(iso);
  }

  function openNativePicker() {
    if (disabled) return;
    typing.current = false;
    commitSmart();
    const el = nativeRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
        return;
      }
    } catch {
      // Fallback cho trình duyệt không hỗ trợ showPicker()
    }
    el.focus();
    el.click();
  }

  const baseWrapper = isFullWidth ? 'relative flex w-full items-center' : 'relative inline-flex items-center';

  return (
    <span className={wrapperClassName ? `${baseWrapper} ${wrapperClassName}` : baseWrapper}>
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        className={className}
        style={{
          ...style,
          paddingRight: 30,
          width: isFullWidth ? '100%' : style?.width ?? 138,
        }}
        disabled={disabled}
        required={required}
        pattern={required ? '\\d{2}/\\d{2}/\\d{4}' : undefined}
        title={title}
        aria-label={ariaLabel}
        value={text}
        onFocus={() => {
          typing.current = true;
          if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
          selectTimerRef.current = setTimeout(() => {
            if (document.activeElement === inputRef.current) {
              inputRef.current?.select();
            }
          }, 0);
        }}
        onBlur={() => {
          if (selectTimerRef.current) {
            clearTimeout(selectTimerRef.current);
            selectTimerRef.current = null;
          }
          typing.current = false;
          commitSmart();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const changed = commitSmart();
            if (changed) e.preventDefault();
          }
        }}
        onChange={handleChange}
      />
      <input
        ref={nativeRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        min={min}
        max={max}
        value={/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) ? String(value) : ''}
        onChange={(e) => {
          typing.current = false;
          const nextIso = e.target.value;
          setText(isoToVn(nextIso));
          onChange(nextIso);
        }}
        style={{
          position: 'absolute',
          right: 0,
          bottom: 0,
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
          border: 0,
          padding: 0,
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={openNativePicker}
        aria-label="Mở lịch chọn ngày"
        title="Chọn từ lịch"
        className="absolute right-0 top-0 flex h-full w-[30px] items-center justify-center text-slate-500 hover:text-[#1e3a8a] disabled:cursor-default disabled:opacity-40"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
    </span>
  );
}
