/**
 * Effort hợp lệ theo model (thuần, dùng chung main + core). `claude --effort` chỉ nhận low/medium/high/xhigh/max và Haiku KHÔNG hỗ trợ effort
 * (models.ts: Haiku không khai báo `efforts`): gửi `--effort high` cho Haiku làm CLI lỗi hoặc bị bỏ qua, nên bỏ hẳn khi model là Haiku.
 * Model "" (CLI tự chọn) vẫn gửi effort: người dùng đã đặt rõ mức đó trong cài đặt.
 */
export const CLAUDE_EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

export function claudeEffortFor(model: string | undefined, effort: string | undefined): string | undefined {
  if (!effort || !(CLAUDE_EFFORT_LEVELS as readonly string[]).includes(effort)) return undefined;
  if (model && /haiku/i.test(model)) return undefined;
  return effort;
}
