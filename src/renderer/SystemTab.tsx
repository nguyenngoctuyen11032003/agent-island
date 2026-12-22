import { Skeleton } from "./design";
import { useT } from "./i18n";
import { Icon } from "./icons";

interface TopProc { name: string; pid: number; cpu: number; ramMb: number; agent: boolean; title?: string; icon?: string; count?: number }
export interface SystemState {
  cpu: number; ramUsedPct: number; ramUsedGb: number; ramTotalGb: number; diskFreeGb?: number; diskTotalGb?: number;
  battery?: { pct: number; charging: boolean; mins: number }; thermal: string; top: TopProc[];
}

/** Có số đọc nhiệt thật? (main trả mã "unavailable"; chuỗi tiếng Việt cũ vẫn coi là không có). */
const hasThermal = (v?: string) => !!v && v !== "unavailable" && v !== "không khả dụng";
const tone = (v: number) => (v >= 90 ? "hot" : v >= 70 ? "warm" : "");
const TONE_C: Record<string, string> = { hot: "var(--ai-danger)", warm: "var(--ai-warning)", "": "var(--accent, var(--ai-accent))" };

/** Ô đo gọn kiểu widget iOS: vòng nhỏ bên trái, số lớn + nhãn bên phải. Ba ô nằm một hàng, cả trang không cần cuộn. */
function Tile({ label, pct, value, sub, hotText, tone: fixed }: { label: string; pct: number; /** Ép sắc thái: với pin, số cao là tốt nên không theo ngưỡng "cao = nóng". */ tone?: "" | "hot"; value: string; sub: string; hotText: string }) {
  const r = 15, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  const tn = fixed ?? tone(p);
  return (
    <div className={`gtile ${tn}`} role="meter" aria-label={label} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
        <circle cx="19" cy="19" r={r} className="g-track" />
        <circle cx="19" cy="19" r={r} className="g-val" style={{ stroke: TONE_C[tn], strokeDasharray: c, strokeDashoffset: c * (1 - p / 100) }} />
      </svg>
      <div className="gt-txt">
        <span className="gt-lbl">{label}</span>
        <span className="gt-num">{value}{tn ? <><span className="ent-sys-warn"><Icon name="warn" size={11} /></span><span className="ent-sr"> ({hotText})</span></> : null}</span>
        <span className="gt-sub">{sub}</span>
      </div>
    </div>
  );
}

export function SystemTab({ s }: { s?: SystemState }) {
  const t = useT();
  // Đang chờ số liệu đầu tiên: khung xương (không còn dấu "…" trần).
  if (!s) return <div className="sys v2"><Skeleton rows={3} label={t("controls.loading" as never)} /></div>;
  const diskPct = s.diskTotalGb ? 100 - ((s.diskFreeGb ?? 0) / s.diskTotalGb) * 100 : undefined;
  const maxCpu = Math.max(1, ...s.top.map((p) => p.cpu));
  return (
    <div className="sys v2">
      <section className="gtiles">
        <Tile label={t("cpu")} pct={s.cpu} value={`${s.cpu}%`} sub={t("cpuLoad")} hotText={t("controls.usageHigh" as never)} />
        <Tile label={t("ram")} pct={s.ramUsedPct} value={`${Math.round(s.ramUsedPct)}%`} sub={`${s.ramUsedGb}/${s.ramTotalGb} GB`} hotText={t("controls.usageHigh" as never)} />
        {s.battery && <Tile label={t("battery")} pct={s.battery.pct} tone={s.battery.pct <= 15 && !s.battery.charging ? "hot" : ""} value={`${s.battery.pct}%`} sub={s.battery.charging ? t("charging") : ""} hotText={t("battery")} />}
        {diskPct !== undefined && <Tile label={t("disk")} pct={diskPct} value={`${Math.round(diskPct)}%`} sub={`${s.diskFreeGb} GB ${t("free")}`} hotText={t("controls.usageHigh" as never)} />}
      </section>
      {/* Chỉ hiện thông tin có thật: pin (nếu có), nhiệt độ (nếu Windows cho đọc). */}
      {hasThermal(s.thermal) && (
        <div className="facts">
          <span className="chip">{t("thermal")}: {s.thermal}</span>
        </div>
      )}
      {s.top.length > 0 && (
        <section className="card">
          <div className="card-head"><Icon name="system" size={13} /><span>{t("topProcs")}</span><span className="grow" /><button className="link" onClick={() => window.island.invoke("system:snooze", 60)}>{t("muteAlerts")}</button></div>
          <ul className="procs">
            {s.top.map((p) => (
              <li key={p.pid}>
                {p.icon ? <img className="p-ic" src={p.icon} alt="" width={24} height={24} /> : <span className="p-av" aria-hidden="true"><Icon name="system" size={14} /></span>}
                <div className="grow">
                  <div className="p-name" title={p.name}>{p.title ?? p.name}{(p.count ?? 1) > 1 && <span className="p-count"> ({p.count})</span>}{p.agent && <em className="src">{t("fromClaude")}</em>}</div>
                  <div className="p-bar"><i className="ent-sys-fill ent-sys-fill" style={{ transform: `scaleX(${p.cpu / maxCpu})` }} /></div>
                </div>
                <span className="mono p-val">{p.cpu}%<small>{p.ramMb} MB</small></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.top.length === 0 && <button className="link" onClick={() => window.island.invoke("system:snooze", 60)}>{t("muteAlerts")}</button>}
    </div>
  );
}
