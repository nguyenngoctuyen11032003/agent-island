/** Hình vẽ số liệu nhỏ dùng chung của island: dãy vạch, cột sóng, đường tiến trình, cung đo. Thuần trình bày (aria do nơi dùng đặt), không hoạt ảnh lặp. */
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/** Số vạch sáng: có tiến độ dù rất nhỏ thì vẫn sáng một vạch; chưa xong thì chưa đầy. */
export function litTicks(value: number, n: number): number {
  const v = clamp01(value);
  return v === 0 ? 0 : v === 1 ? n : Math.min(n - 1, Math.max(1, Math.round(v * n)));
}

/** Dãy vạch đứng: phần đã qua sáng màu, phần còn lại mờ. */
export function Ticks({ value, n = 40, tall = false }: { value: number; n?: number; tall?: boolean }) {
  const lit = litTicks(value, n);
  return <span className={`lz-ticks${tall ? " tall" : ""}`} aria-hidden="true">{Array.from({ length: n }, (_, i) => <i key={i} className={i < lit ? (i === lit - 1 ? "on head" : "on") : undefined} />)}</span>;
}

/** Cột sóng quanh trục giữa: mỗi cột là một mẫu 0..100, mới nhất ở bên phải; chưa có mẫu thì là chấm mờ. */
export function Bars({ values, n = 40 }: { values: readonly number[]; n?: number }) {
  const pad = Math.max(0, n - values.length), v = values.slice(-n);
  return (
    <span className="lz-bars" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const x = i < pad ? undefined : v[i - pad];
        return <i key={i} className={x === undefined ? "none" : x >= 90 ? "hot" : x >= 70 ? "warm" : undefined} style={{ height: x === undefined ? undefined : `${Math.max(10, clamp01(x / 100) * 100)}%` }} />;
      })}
    </span>
  );
}

/** Đường đi có núm ở vị trí hiện tại (kiểu chuyến bay). */
export function Track({ value }: { value: number }) {
  const p = clamp01(value) * 100;
  return <span className="lz-track" aria-hidden="true"><i style={{ width: `${p}%` }} /><b style={{ left: `${p}%` }} /></span>;
}

/** Cung đo 270° (hoặc vòng tròn đủ khi `full`), số nằm giữa. */
export function Gauge({ value, full = false, children }: { value: number; full?: boolean; children: React.ReactNode }) {
  const r = 22, c = 2 * Math.PI * r, arc = full ? c : c * 0.75, rot = `rotate(${full ? -90 : 135} 26 26)`;
  return (
    <span className={`lz-gauge${full ? " full" : ""}`}>
      <svg viewBox={full ? "0 0 52 52" : "0 0 52 46"} aria-hidden="true">
        <circle cx="26" cy="26" r={r} className="lz-g-bg" strokeDasharray={`${arc} ${c}`} transform={rot} />
        {value > 0 && <circle cx="26" cy="26" r={r} className="lz-g-fg" strokeDasharray={`${arc * clamp01(value)} ${c}`} transform={rot} />}
      </svg>
      {children !== null && <span className="lz-g-in" data-overlap-ok="số nằm trong cung đo theo thiết kế">{children}</span>}
    </span>
  );
}

/* ---- Lịch sử CPU: gom từ ảnh chụp trạng thái trong lúc app chạy, chỉ nằm trong bộ nhớ ---- */
const CPU_MAX = 40;
let cpuLog: readonly number[] = [];
let lastSample: unknown;
/** Gọi mỗi khi có ảnh chụp mới; cùng một đối tượng số liệu thì không ghi hai lần. */
export function noteCpu(s: { cpu: number } | undefined): void {
  if (!s || s === lastSample || !Number.isFinite(s.cpu)) return;
  lastSample = s;
  cpuLog = [...cpuLog.slice(-(CPU_MAX - 1)), s.cpu];
}
export const cpuHistory = (): readonly number[] => cpuLog;
