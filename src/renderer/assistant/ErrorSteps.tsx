import { useEffect, useRef, useState } from "react";
import type { ProviderId } from "../../core/provider-types";
import { useT } from "../i18n";
import { Icon } from "../icons";
import { copyText } from "./copy";
import { errorSteps, type UiErrorCode } from "./errors";
import { fmt } from "./hooks";
import { CopyIcon } from "./icons";

/** Hướng dẫn từng bước khi thiếu CLI / chưa đăng nhập: danh sách có số, lệnh sao chép được (chỉ hiển thị, không tự chạy). */
export function ErrorSteps({ code, provider, loginCmd }: { code: UiErrorCode; provider: ProviderId; loginCmd?: string }) {
  const t = useT();
  const steps = errorSteps(code, provider, loginCmd);
  const [copied, setCopied] = useState<string | null>(null);
  const tm = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tm.current), []);
  if (!steps.length) return null;
  const p = t(`models.${provider}`);
  const copy = (cmd: string) => void copyText(cmd).then((ok) => { if (!ok) return; setCopied(cmd); clearTimeout(tm.current); tm.current = setTimeout(() => setCopied(null), 1400); });
  return (
    <ol className="asp-steps" aria-label={t("assistant.stepsTitle")}>
      {steps.map((s) => (
        <li key={s.key}>
          <span>{s.key === "install" ? fmt(t("assistant.step_install"), { p }) : t(`assistant.step_${s.key}`)}{s.key === "install" && !s.cmd ? `: ${t("assistant.step_installWeb")}` : ""}</span>
          {s.cmd && (
            <span className="asp-cmd">
              <code>{s.cmd}</code>
              <button type="button" className="aix-mini" onClick={() => copy(s.cmd!)} aria-label={t("assistant.copyCmd")} title={t("assistant.copyCmd")}>
                {copied === s.cmd ? <Icon name="check" size={14} /> : <CopyIcon size={14} />}<span aria-live="polite">{copied === s.cmd ? t("assistant.cmdCopied") : ""}</span>
              </button>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
