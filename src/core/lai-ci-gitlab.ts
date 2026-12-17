/**
 * Ánh xạ webhook GitLab (`Pipeline Hook`) → LiveActivityInput. Lõi thuần.
 * Chỉ lấy: đường dẫn dự án, tên/số pipeline, nhánh (ref), trạng thái. KHÔNG lấy thông điệp commit, tên/email người dùng, URL.
 */
import type { LaResult, LaTone, LiveActivityInput } from "./m9-types";
import { CI_DONE_EXPIRES_SEC, CI_RUNNING_EXPIRES_SEC, ciTitle, err, type CiMapped } from "./lai-ci-github";
import { ciActivityId, cleanText, own, ownObj, ownStr, posInt } from "./lai-ci-text";

const PROJECT_RE = /^[A-Za-z0-9_.\/-]{1,255}$/;

type Row = { text: string; tone: LaTone; phase: "running" | "done"; kind: "progress" | "status" };
const run = (text: string, tone: LaTone): Row => ({ text, tone, phase: "running", kind: "progress" });
const fin = (text: string, tone: LaTone): Row => ({ text, tone, phase: "done", kind: "status" });
const STATUSES: Record<string, Row> = {
  running: run("Đang chạy", "run"),
  pending: run("Đang chờ", "wait"),
  created: run("Đang chờ", "wait"),
  waiting_for_resource: run("Đang chờ", "wait"),
  preparing: run("Đang chuẩn bị", "wait"),
  scheduled: run("Đã lên lịch", "wait"),
  success: fin("Thành công", "done"),
  failed: fin("Thất bại", "danger"),
  canceled: fin("Đã hủy", "warn"),
  canceling: fin("Đang hủy", "warn"),
  skipped: fin("Bỏ qua", "warn"),
  manual: fin("Chờ thao tác", "wait"),
};

const isPipelineKind = (kind: unknown): boolean => typeof kind === "string" && /^(pipeline hook|pipeline)$/i.test(kind.trim());

/** `kind` = giá trị header `X-Gitlab-Event` (ví dụ "Pipeline Hook"). Sự kiện khác → null. */
export function mapGitlabEventDetailed(kind: unknown, payload: unknown): LaResult<CiMapped | null> {
  const kindOk = isPipelineKind(kind) || (kind === undefined && own(payload, "object_kind") === "pipeline");
  if (!kindOk) return { ok: true, value: null };
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return err("bad_schema", "Payload pipeline không hợp lệ.", "payload");
  const attrs = ownObj(payload, "object_attributes");
  if (!attrs) return err("bad_schema", "Thiếu object_attributes.", "object_attributes");

  const row = STATUSES[ownStr(attrs, "status") ?? ""];
  if (!row) return { ok: true, value: null };

  const project = ownObj(payload, "project");
  const path = ownStr(project, "path_with_namespace");
  if (!path || !PROJECT_RE.test(path)) return err("bad_schema", "Thiếu hoặc sai đường dẫn dự án.", "project.path_with_namespace");
  const pid = posInt(own(attrs, "id"));
  if (!pid) return err("bad_schema", "Thiếu hoặc sai id pipeline.", "object_attributes.id");
  const id = ciActivityId("gitlab", path, pid);
  if (!id) return err("bad_schema", "Không dựng được id.", "object_attributes.id");

  const iid = posInt(own(attrs, "iid")) ?? pid;
  const name = cleanText(own(attrs, "name"), 80) || `Pipeline #${iid}`;
  const ref = cleanText(own(attrs, "ref"), 80);
  const subtitle = cleanText(ref ? `${name} · ${ref}` : name, 200);
  // visibility_level: 0 riêng tư, 10 nội bộ, 20 công khai. Thiếu → riêng tư.
  const privacy = own(project, "visibility_level") === 20 ? "public" : "private";

  const input: LiveActivityInput = row.kind === "progress"
    ? { id, kind: "progress", title: ciTitle(row.text, path), subtitle, progress: null, tone: row.tone, expiresIn: CI_RUNNING_EXPIRES_SEC, privacy }
    : { id, kind: "status", title: ciTitle(row.text, path), subtitle, tone: row.tone, expiresIn: CI_DONE_EXPIRES_SEC, privacy };
  return { ok: true, value: { input, phase: row.phase, attempt: 1 } };
}

export function mapGitlabEvent(kind: string, payload: unknown): LiveActivityInput | null {
  const r = mapGitlabEventDetailed(kind, payload);
  return r.ok && r.value ? r.value.input : null;
}
