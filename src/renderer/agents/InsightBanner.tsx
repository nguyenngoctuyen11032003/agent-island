// Dải cảnh báo phiên (ngữ cảnh đầy, hạn mức, lặp lệnh lỗi, chạy lâu). Mỗi cảnh báo nói rõ số liệu, nguồn và độ trễ; bấm để mở phiên, nút "Bỏ qua".
import type { SessionInsight } from "../../core/agent-types";
import type { UsageInfo } from "../../core/usage";
import type { Lang } from "../i18n";
import { Icon } from "../icons";
import { useTe, type Te } from "./i18n";
import { describeInsight, type InsightView } from "./insight-model";

export interface InsightBannerViewProps {
  insights: SessionInsight[];
  usage: UsageInfo[];
  now: number;
  lang: Lang;
  te: Te;
  nameOf(sessionId: string): string;
  onDismiss(id: string): void;
  onOpen(sessionId: string): void;
  /** Số cảnh báo tối đa hiện cùng lúc (mặc định 4); phần dư gom vào "+n". */
  max?: number;
}

/** Bản thuần (không hook): nhận `te`/`lang` qua props để test gọi thẳng. */
export function InsightBannerView(p: InsightBannerViewProps) {
  if (p.insights.length === 0) return null;
  const max = p.max ?? 4;
  const views: InsightView[] = p.insights.map((i) => describeInsight(i, { te: p.te, lang: p.lang, now: p.now, usage: p.usage, nameOf: p.nameOf }));
  const shown = views.slice(0, max);
  return (
    <section className="ax-ins" aria-label={p.te("insRegion")} aria-live="polite">
      <ul className="ax-ins-list">
        {shown.map((v) => (
          <li key={v.id} className={`ax-ins-item ${v.tone}`} data-kind={v.kind}>
            <button type="button" className="ax-ins-main" aria-label={`${v.title}. ${p.te("insOpen", { name: v.sessionName })}`} title={p.te("insOpen", { name: v.sessionName })} onClick={() => p.onOpen(v.sessionId)}>
              <span className="ax-ins-ic"><Icon name="warn" size={15} /></span>
              <span className="ax-ins-text">
                <b className="ax-ins-title">{v.title}</b>
                <span className="ax-ins-sess">{p.te("insFor", { name: v.sessionName })}</span>
                {v.hint && <span className="ax-ins-hint">{v.hint}</span>}
                {v.source && <span className="ax-ins-src">{v.source}</span>}
              </span>
            </button>
            <button type="button" className="ax-ins-x" aria-label={p.te("insDismissAria", { what: v.title })} onClick={() => p.onDismiss(v.id)}>{p.te("insDismiss")}</button>
          </li>
        ))}
      </ul>
      {views.length > shown.length && <div className="ax-ins-more">+{views.length - shown.length}</div>}
    </section>
  );
}

export function InsightBanner(p: Omit<InsightBannerViewProps, "te" | "lang">) {
  const { lang, te } = useTe();
  return <InsightBannerView {...p} lang={lang} te={te} />;
}
