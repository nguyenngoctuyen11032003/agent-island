/**
 * Ánh xạ sự kiện webhook GitHub Actions (`workflow_run`) → LiveActivityInput. Lõi thuần (không mạng, không bí mật).
 * Chỉ lấy: tên repo, tên workflow, nhánh, trạng thái/kết luận, số lần chạy lại. KHÔNG lấy thông điệp commit, tên/email tác giả, URL.
 */
import type { LaError, LaErrorCode, LaResult, LaTone, LiveActivityInput } from "./m9-types";
import { ciActivityId, cleanText, own, ownObj, ownStr, posInt, truncate } from "./lai-ci-text";

export const CI_RUNNING_EXPIRES_SEC = 3600;
export const CI_DONE_EXPIRES_SEC = 300;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

export interface CiMapped {
  input: LiveActivityInput;
  phase: "running" | "done";
  /** Lần chạy (GitHub `run_attempt`); chạy lại tăng dần. Dùng chống sự kiện đến sai thứ tự. */
  attempt: number;
}

export const err = (code: LaErrorCode, message: string, field?: string): LaResult<never> => {
  const error: LaError = { code, message, ...(field ? { field } : {}) };
  return { ok: false, error };
};

const CONCLUSIONS: Record<string, { text: string; tone: LaTone }> = {
  success: { text: "Thành công", tone: "done" },
  neutral: { text: "Hoàn tất", tone: "info" },
  failure: { text: "Thất bại", tone: "danger" },
  timed_out: { text: "Quá thời gian", tone: "danger" },
  startup_failure: { text: "Không khởi động được", tone: "danger" },
  cancelled: { text: "Đã hủy", tone: "warn" },
  skipped: { text: "Bỏ qua", tone: "warn" },
  action_required: { text: "Cần xử lý", tone: "warn" },
  stale: { text: "Quá hạn", tone: "warn" },
};
const RUNNING_STATUSES = new Set(["requested", "in_progress", "queued", "waiting", "pending"]);

/** Ghép "<trạng thái> · <dự án>" vừa trong 120 ký tự, ưu tiên giữ nguyên phần trạng thái. */
export function ciTitle(state: string, project: string, max = 120): string {
  const head = `${state} · `;
  return `${head}${truncate(project, Math.max(1, max - head.length))}`;
}

/** Bản đầy đủ: trả cả pha/lần chạy cho bộ xử lý webhook. `ok:true,value:null` = bỏ qua (không phải lỗi). */
export function mapGithubEventDetailed(eventName: unknown, payload: unknown): LaResult<CiMapped | null> {
  if (eventName !== "workflow_run") return { ok: true, value: null };
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return err("bad_schema", "Payload workflow_run không hợp lệ.", "payload");
  const run = ownObj(payload, "workflow_run");
  if (!run) return err("bad_schema", "Thiếu workflow_run.", "workflow_run");

  const action = ownStr(payload, "action");
  const status = ownStr(run, "status");
  let phase: "running" | "done" | null = null;
  if (action === "requested" || action === "in_progress") phase = "running";
  else if (action === "completed") phase = "done";
  else if (action === undefined) phase = status === "completed" ? "done" : status !== undefined && RUNNING_STATUSES.has(status) ? "running" : null;
  if (!phase) return { ok: true, value: null };

  const repo = ownStr(ownObj(payload, "repository"), "full_name") ?? ownStr(ownObj(run, "repository"), "full_name");
  if (!repo || !REPO_RE.test(repo)) return err("bad_schema", "Thiếu hoặc sai tên repo.", "repository.full_name");
  const runId = posInt(own(run, "id"));
  if (!runId) return err("bad_schema", "Thiếu hoặc sai id lần chạy.", "workflow_run.id");
  const id = ciActivityId("github", repo, runId);
  if (!id) return err("bad_schema", "Không dựng được id.", "workflow_run.id");

  const wfName = cleanText(own(run, "name"), 80) || cleanText(own(ownObj(payload, "workflow"), "name"), 80) || "Workflow";
  const branch = cleanText(own(run, "head_branch"), 80);
  const subtitle = cleanText(branch ? `${wfName} · ${branch}` : wfName, 200);
  const attemptN = Number(posInt(own(run, "run_attempt")) ?? "1");
  const attempt = Number.isSafeInteger(attemptN) ? attemptN : 1;
  // Repo công khai mới hiển thị khi chia sẻ màn hình; thiếu thông tin → coi là riêng tư.
  const privacy = own(ownObj(payload, "repository"), "private") === false ? "public" : "private";

  let input: LiveActivityInput;
  if (phase === "running") {
    input = { id, kind: "progress", title: ciTitle("Đang chạy", repo), subtitle, progress: null, tone: "run", expiresIn: CI_RUNNING_EXPIRES_SEC, privacy };
  } else {
    const c = CONCLUSIONS[ownStr(run, "conclusion") ?? ""] ?? { text: "Kết thúc", tone: "warn" as const };
    input = { id, kind: "status", title: ciTitle(c.text, repo), subtitle, tone: c.tone, expiresIn: CI_DONE_EXPIRES_SEC, privacy };
  }
  return { ok: true, value: { input, phase, attempt } };
}

/** `mapGithubEvent(tên sự kiện X-GitHub-Event, payload đã parse)`: sự kiện không quan tâm hoặc payload hỏng → null. */
export function mapGithubEvent(eventName: string, payload: unknown): LiveActivityInput | null {
  const r = mapGithubEventDetailed(eventName, payload);
  return r.ok && r.value ? r.value.input : null;
}
