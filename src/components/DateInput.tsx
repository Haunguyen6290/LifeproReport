'use client';
import { useEffect, useRef, useState } from 'react';
import { formatDateTyping, isoToVn, parseSmartDate, vnToIso } from '@/lib/dateParse';

export function DateInput({
  value,
  onChange,
  className,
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

  useEffect(() => {
    if (!typing.current) setText(isoToVn(value));
  }, [value]);

  const isFullWidth = fullWidth ?? /\bw-full\b/.test(className ?? '');

  function commitSmart() {
    const trimmed = text.trim();
    if (!trimmed) {
      if (value) onChange('');
      setText('');
      return;
    }
    const iso = parseSmartDate(trimmed);
    if (iso) {
      setText(isoToVn(iso));
      if (iso !== (value ?? '')) onChange(iso);
    } else {
      setText(isoToVn(value));
    }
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

    if (next === '') {
      onChange('');
      return;
    }
    const iso = vnToIso(next);
    if (iso) onChange(iso);
  }

  return (
    <span
      className={isFullWidth ? 'relative flex w-full items-center' : 'relative inline-flex items-center'}
    >
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        placeholder={placeholder}
        className={className}
        style={{ ...style, paddingRight: 30, minWidth: isFullWidth ? undefined : 132 }}
        disabled={disabled}
        required={required}
        title={title}
        aria-label={ariaLabel}
        value={text}
        onFocus={() => {
          typing.current = true;
          setTimeout(() => inputRef.current?.select(), 0);
        }}
        onBlur={() => {
          typing.current = false;
          commitSmart();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitSmart();
        }}
        onChange={handleChange}
      />
      <input
        type="date"
        tabIndex={-1}
        aria-hidden
        disabled={disabled}
        min={min}
        max={max}
        value={/^\d{4}-\d{2}-\d{2}$/.test(String(value ?? '')) ? String(value) : ''}
        onChange={(e) => {
          typing.current = false;
          onChange(e.target.value);
        }}
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          height: '100%',
          width: 30,
          opacity: 0,
          cursor: disabled ? 'default' : 'pointer',
          padding: 0,
          border: 0,
          background: 'transparent',
        }}
      />
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        style={{ position: 'absolute', right: 8, color: '#64748b', pointerEvents: 'none' }}
      >
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    </span>
  );
}
