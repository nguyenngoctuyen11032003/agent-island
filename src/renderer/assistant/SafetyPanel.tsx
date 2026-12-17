import { useEffect, useState } from "react";
import { PROVIDER_IDS } from "../../core/provider-types";
import { useT } from "../i18n";
import * as io from "./transport";

/**
 * Khối "Quyền hạn thực sự của CLI" cho Cài đặt › Trợ lý (người tích hợp gắn vào settings-tabs/assistant.tsx — file này chỉ là thành phần).
 * Dữ liệu từ chat:safety (describeProviderSafety: suy ra từ đối số thật). Chỉ hiển thị.
 */
export function SafetyPanel({ info }: { info?: Record<"claude" | "codex", io.SafetyInfo> | null }) {
  const t = useT();
  const [state, setState] = useState<Record<"claude" | "codex", io.SafetyInfo> | null | undefined>(info);
  useEffect(() => { if (info === undefined) void io.safety().then(setState); }, [info]);
  const data = info === undefined ? state : info;
  return (
    <section className="asp-safe" aria-label={t("assistant.safeTitle")}>
      <h3 className="asp-safe-t">{t("assistant.safeTitle")}</h3>
      <p className="asp-hint">{t("assistant.safeDesc")}</p>
      {!data ? <p className="asp-hint">{t("assistant.safeUnavailable")}</p> : (
        <ul className="asp-rows">
          {PROVIDER_IDS.map((id) => {
            const s = data[id];
            const key = s.sandbox === "read-only" ? "safe_read_only" : s.sandbox === "restricted" ? "safe_restricted" : "safe_unknown";
            return (
              <li key={id} className={`asp-safe-row ${s.sandbox === "unknown" ? "bad" : ""}`}>
                <b>{t(`models.${id}`)}</b> <span className="asp-chip">{t(`assistant.${key}`)}</span>
                <span className="asp-meta"> {s.tools.length ? `${t("assistant.safeTools")}: ${s.tools.join(", ")}` : t("assistant.safeNoTools")} · {s.webSearch ? t("assistant.safeWebOn") : t("assistant.safeWebOff")}</span>
                <div className="asp-hint">{s.note}</div>
                {s.violations.length > 0 && <div className="asp-red">{s.violations.join("; ")}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
