import { useEffect, useState } from "react";
import { Skeleton } from "./design";
import { useT } from "./i18n";
import { Icon } from "./icons";
import { Bars, Gauge, cpuHistory } from "./viz";

interface TopProc { name: string; pid: number; cpu: number; ramMb: number; agent: boolean; title?: string; icon?: string; count?: number }
export interface SystemState {
  cpu: number; ramUsedPct: number; ramUsedGb: number; ramTotalGb: number; diskFreeGb?: number; diskTotalGb?: number;
  battery?: { pct: number; charging: boolean; mins: number }; thermal: string; top: TopProc[];
}

/** Có số đọc nhiệt thật? (main trả mã "unavailable"; chuỗi tiếng Việt cũ vẫn coi là không có). */
const hasThermal = (v?: string) => !!v && v !== "unavailable" && v !== "không khả dụng";
const tone = (v: number) => (v >= 90 ? "hot" : v >= 70 ? "warm" : "");

/** Một chỉ số: cung đo có số ở giữa, tên và chi tiết bên dưới. Mỗi chỉ số một màu; vượt ngưỡng thì đổi sang màu cảnh báo kèm biểu tượng. */
function Meter({ id, label, pct, value, sub, hotText, tone: fixed }: { id: string; label: string; pct: number; /** Ép sắc thái: với pin, số cao là tốt nên không theo ngưỡng "cao = nóng". */ tone?: "" | "hot"; value: string; sub: string; hotText: string }) {
  const p = Math.max(0, Math.min(100, pct));
  const tn = fixed ?? tone(p);
  return (
    <div className={`sm ${id} ${tn}`} role="meter" aria-label={label} aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <Gauge value={p / 100}><b>{value}</b></Gauge>
      <span className="sm-lbl">{label}{tn ? <><span className="ent-sys-warn"><Icon name="warn" size={12} /></span><span className="ent-sr"> ({hotText})</span></> : null}</span>
      <span className="sm-sub">{sub}</span>
    </div>
  );
}

export function SystemTab({ s }: { s?: SystemState }) {
  const t = useT();
  useEffect(() => {
    void window.island.invoke("system:watch", true);
    return () => { void window.island.invoke("system:watch", false); };
  }, []);
  // Đang chờ số liệu đầu tiên: khung xương (không còn dấu "…" trần).
  const [until, setUntil] = useState(0);
  useEffect(() => { void Promise.resolve().then(() => window.island.invoke<{ settings?: { systemAlertSnoozeUntil?: number } }>("settings:get")).then((r) => setUntil(r?.settings?.systemAlertSnoozeUntil ?? 0), () => undefined); }, []);
  const mute = (min: number) => { void window.island.invoke("system:snooze", min).then(() => setUntil(min ? Date.now() + min * 60_000 : 0), () => undefined); };
  const muted = until > Date.now();
  const muteBtn = (
    <button type="button" className="link ent-sys-mute" onClick={() => mute(muted ? 0 : 60)}>
      {muted ? `${t("controls.mutedUntil" as never)} ${new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${t("controls.unmuteAlerts" as never)}` : t("muteAlerts")}
    </button>
  );
  if (!s) return <div className="sys v2"><Skeleton rows={3} label={t("controls.loading" as never)} /></div>;
  const diskPct = s.diskTotalGb ? 100 - ((s.diskFreeGb ?? 0) / s.diskTotalGb) * 100 : undefined;
  const maxCpu = Math.max(1, ...s.top.map((p) => p.cpu));
  return (
    <div className="sys v2">
      <section className={`sys-cpu ${tone(s.cpu)}`} role="meter" aria-label={t("cpu")} aria-valuenow={Math.round(s.cpu)} aria-valuemin={0} aria-valuemax={100}>
        <span className="sys-cpu-n"><b>{Math.round(s.cpu)}<small>%</small></b><span>{t("cpu")}{tone(s.cpu) ? <><span className="ent-sys-warn"><Icon name="warn" size={12} /></span><span className="ent-sr"> ({t("controls.usageHigh" as never)})</span></> : null}</span></span>
        <Bars values={cpuHistory()} />
      </section>
      <section className="sms">
        <Meter id="ram" label={t("ram")} pct={s.ramUsedPct} value={`${Math.round(s.ramUsedPct)}%`} sub={`${s.ramUsedGb}/${s.ramTotalGb} GB`} hotText={t("controls.usageHigh" as never)} />
        {s.battery && <Meter id="bat" label={t("battery")} pct={s.battery.pct} tone={s.battery.pct <= 15 && !s.battery.charging ? "hot" : ""} value={`${s.battery.pct}%`} sub={s.battery.charging ? t("charging") : ""} hotText={t("battery")} />}
        {diskPct !== undefined && <Meter id="disk" label={t("disk")} pct={diskPct} value={`${Math.round(diskPct)}%`} sub={`${s.diskFreeGb} GB ${t("free")}`} hotText={t("controls.usageHigh" as never)} />}
      </section>
      {/* Chỉ hiện thông tin có thật: pin (nếu có), nhiệt độ (nếu Windows cho đọc). */}
      {hasThermal(s.thermal) && (
        <div className="facts">
          <span className="chip">{t("thermal")}: {s.thermal}</span>
        </div>
      )}
      {s.top.length > 0 && (
        <section className="card">
          <div className="card-head ent-sys-head"><Icon name="system" size={14} /><span>{t("topProcs")}</span><span className="grow" />{muteBtn}</div>
          <ul className="procs">
            {s.top.map((p) => (
              <li key={p.pid}>
                {p.icon ? <img className="p-ic" src={p.icon} alt="" width={24} height={24} /> : <span className="p-av" aria-hidden="true"><Icon name="system" size={14} /></span>}
                <div className="grow">
                  <div className="p-name" title={p.name}>{p.title ?? p.name}{(p.count ?? 1) > 1 && <span className="p-count"> ({p.count})</span>}{p.agent && <em className="src">{t("fromClaude")}</em>}</div>
                  <div className="p-bar"><i className="ent-sys-fill" style={{ transform: `scaleX(${p.cpu / maxCpu})` }} /></div>
                </div>
                <span className="mono p-val">{p.cpu}%<small>{p.ramMb} MB</small></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.top.length === 0 && muteBtn}
    </div>
  );
}
