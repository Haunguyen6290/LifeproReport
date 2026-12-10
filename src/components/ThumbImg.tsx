'use client';
import type { ImgHTMLAttributes } from 'react';
import { thumbUrl } from '@/lib/image-urls';

export function ThumbImg({ src, alt = '', ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string }) {
  return (
    <img
      src={thumbUrl(src)}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={(e) => { const t = e.currentTarget; if (t.src !== src) t.src = src; }}
      {...rest}
    />
  );
}
