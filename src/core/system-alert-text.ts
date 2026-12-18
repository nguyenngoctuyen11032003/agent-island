/** Chữ cảnh báo hiệu năng theo ngôn ngữ (A4-05). Thuần: main gọi với ngôn ngữ trong cài đặt, như các module calendar/peeks/notifications. */
export type Lang = "vi" | "en";

export interface AlertInput {
  cpu: number;
  /** CPU vượt ngưỡng đủ 30 giây. */
  cpuSustained: boolean;
  ramPct: number;
  ramThreshold: number;
  battery?: { pct: number; charging: boolean };
  thermal: string;
}

export function alertReasons(i: AlertInput, lang: Lang): string[] {
  const en = lang === "en";
  const r: string[] = [];
  if (i.cpuSustained) r.push(en ? `CPU ${i.cpu}% for 30 seconds` : `CPU ${i.cpu}% liên tục 30 giây`);
  if (i.ramPct >= i.ramThreshold) r.push(`RAM ${i.ramPct}%`);
  if (i.battery && !i.battery.charging && i.battery.pct < 15) r.push(en ? `Battery ${i.battery.pct}%` : `Pin ${i.battery.pct}%`);
  if (i.thermal === "serious" || i.thermal === "critical") r.push(en ? `Thermal pressure: ${i.thermal}` : `Áp lực nhiệt: ${i.thermal}`);
  return r;
}

export function culpritText(t: { name: string; cpu: number; agent?: boolean }, lang: Lang): string {
  return `${t.name} ${t.cpu}% CPU${t.agent ? (lang === "en" ? " (Claude session)" : " (thuộc phiên Claude)") : ""}`;
}

export function systemPermissionNote(lang: Lang): string {
  return lang === "en"
    ? "No admin rights needed. Sensor temperature: not read (needs a driver/admin rights)"
    : "Không cần quyền admin. Nhiệt độ cảm biến: không đọc (cần driver/quyền admin)";
}
