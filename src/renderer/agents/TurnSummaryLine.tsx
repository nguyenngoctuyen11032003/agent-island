// Dòng tóm tắt khi xong một lượt: kết quả thật, số file đổi, thời gian. Trường nào hook không đưa thì không hiện.
import type { TurnSummary } from "../../core/agent-types";
import { Icon } from "../icons";
import { turnDuration } from "./format";
import { useTe, type AxKey, type Te } from "./i18n";

const LABEL: Record<TurnSummary["outcome"], AxKey> = { success: "sumSuccess", error: "sumError", "needs-you": "sumNeeds", unknown: "sumUnknown" };
const ICON: Record<TurnSummary["outcome"], string> = { success: "check", error: "warn", "needs-you": "bell", unknown: "pause" };

export function TurnSummaryLineView({ summary, te }: { summary: TurnSummary; te: Te }) {
  const label = te(LABEL[summary.outcome]);
  const bits: string[] = [];
  if (summary.filesChanged) bits.push(te("sumFiles", { n: summary.filesChanged }));
  if (summary.toolCalls) bits.push(te("sumTools", { n: summary.toolCalls }));
  if (summary.durationMs !== undefined) bits.push(turnDuration(summary.durationMs));
  return (
    <div className={`ax-sum ${summary.outcome}`} role="group" aria-label={te("sumAria", { outcome: label })}>
      <span className="ax-sum-badge"><Icon name={ICON[summary.outcome]} size={12} />{label}</span>
      {bits.map((b, i) => <span key={i} className="ax-sum-bit">{b}</span>)}
      {summary.line && <span className="ax-sum-line sens" title={summary.line}>{summary.line}</span>}
    </div>
  );
}

export function TurnSummaryLine({ summary }: { summary: TurnSummary }) {
  const { te } = useTe();
  return <TurnSummaryLineView summary={summary} te={te} />;
}
