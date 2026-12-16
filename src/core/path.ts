/** basename không phụ thuộc hệ điều hành (chấp nhận cả / và \). */
export function basename(p: string): string {
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || p;
}
