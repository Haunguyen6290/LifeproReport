/** Cache 1 năm: tên file có dấu thời gian nên nội dung không bao giờ đổi. */
export const CACHE_1Y = '31536000';

/** Ảnh đính kèm có bản thu nhỏ cùng tên + hậu tố _t (ảnh cũ chưa có thì ThumbImg tự lùi về ảnh gốc). */
export function thumbUrl(url: string): string {
  if (!url.includes('/attachments/') || /_t\.jpg(\?.*)?$/.test(url)) return url;
  return url.replace(/\.jpg(\?.*)?$/, '_t.jpg$1');
}

export function thumbPath(path: string): string {
  return path.replace(/\.jpg$/, '_t.jpg');
}
