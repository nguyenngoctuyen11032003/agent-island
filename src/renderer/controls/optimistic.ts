/**
 * Cập nhật lạc quan cho Điều khiển nhanh: khi người dùng bấm, giao diện đổi ngay (giá trị "chờ"); poll trả giá trị cũ
 * trong lúc lệnh chạy không làm nút nhảy ngược. Lệnh xong (thành công hay lỗi) → bỏ giá trị chờ, hiển thị trạng thái thật
 * main vừa đọc lại: lỗi thì tự hoàn tác về giá trị cũ. Mỗi lần bấm có seq tăng dần để lệnh cũ về muộn không xoá lệnh mới.
 */
export type Overrides = Readonly<Record<string, { value: unknown; seq: number; since: number }>>;

export function begin(o: Overrides, key: string, value: unknown, seq: number, now: number): Overrides {
  return { ...o, [key]: { value, seq, since: now } };
}

export function settle(o: Overrides, key: string, seq: number): Overrides {
  if (o[key]?.seq !== seq) return o;
  const { [key]: _drop, ...rest } = o;
  return rest;
}

/** Bỏ giá trị chờ quá `maxAgeMs` (lệnh treo / cửa sổ ngủ). */
export function prune(o: Overrides, now: number, maxAgeMs: number): Overrides {
  const keys = Object.keys(o).filter((k) => now - o[k]!.since > maxAgeMs);
  if (!keys.length) return o;
  const out = { ...o };
  for (const k of keys) delete (out as Record<string, unknown>)[k];
  return out;
}

export function view<T>(server: T, o: Overrides, key: string): T {
  const p = o[key];
  return p ? (p.value as T) : server;
}
