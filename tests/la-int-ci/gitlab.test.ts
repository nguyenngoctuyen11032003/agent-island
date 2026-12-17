import { describe, expect, it } from "vitest";
import { mapGitlabEvent, mapGitlabEventDetailed } from "../../src/core/lai-ci-gitlab";
import { checkInput } from "./helpers";

const pipe = (status: string, attrs: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  object_kind: "pipeline",
  object_attributes: { id: 31, iid: 7, ref: "main", status, ...attrs },
  project: { id: 1, path_with_namespace: "grupo/sub/proj", visibility_level: 20 },
  user: { name: "Người Bí Mật", username: "bi-mat", email: "u@example.com" },
  commit: { message: "THÔNG ĐIỆP COMMIT", author: { name: "Tác Giả", email: "t@example.com" } },
  ...over,
});

describe("mapGitlabEvent: Pipeline Hook", () => {
  it("mọi trạng thái", () => {
    const table: Array<[string, "progress" | "status", string, string]> = [
      ["running", "progress", "run", "Đang chạy"], ["pending", "progress", "wait", "Đang chờ"], ["created", "progress", "wait", "Đang chờ"],
      ["waiting_for_resource", "progress", "wait", "Đang chờ"], ["preparing", "progress", "wait", "Đang chuẩn bị"], ["scheduled", "progress", "wait", "Đã lên lịch"],
      ["success", "status", "done", "Thành công"], ["failed", "status", "danger", "Thất bại"], ["canceled", "status", "warn", "Đã hủy"],
      ["canceling", "status", "warn", "Đang hủy"], ["skipped", "status", "warn", "Bỏ qua"], ["manual", "status", "wait", "Chờ thao tác"],
    ];
    for (const [s, kind, tone, text] of table) {
      const i = mapGitlabEvent("Pipeline Hook", pipe(s))!;
      expect(i.kind, s).toBe(kind);
      expect(i.tone, s).toBe(tone);
      expect(i.title.startsWith(text + " · "), i.title).toBe(true);
      expect(i.expiresIn).toBe(kind === "progress" ? 3600 : 300);
      if (kind === "progress") expect(i.progress).toBeNull();
      expect(i.id).toBe("ci:gitlab:grupo.sub.proj:31");
      expect(i.subtitle).toBe("Pipeline #7 · main");
      expect(checkInput(i), s).toEqual([]);
    }
  });
  it("tên pipeline riêng, tag, riêng tư mặc định khi thiếu visibility", () => {
    const i = mapGitlabEvent("Pipeline Hook", pipe("running", { name: "Build nightly", ref: "v1.0" }, { project: { path_with_namespace: "a/b" } }))!;
    expect(i.subtitle).toBe("Build nightly · v1.0");
    expect(i.privacy).toBe("private");
    expect(mapGitlabEvent("Pipeline Hook", pipe("running"))!.privacy).toBe("public");
    expect(mapGitlabEvent("Pipeline Hook", pipe("running", {}, { project: { path_with_namespace: "a/b", visibility_level: 0 } }))!.privacy).toBe("private");
  });
  it("kind khác / status lạ → null; không có header dùng object_kind", () => {
    for (const k of ["Push Hook", "Job Hook", "Merge Request Hook", ""]) expect(mapGitlabEventDetailed(k, pipe("running"))).toEqual({ ok: true, value: null });
    expect(mapGitlabEventDetailed("Pipeline Hook", pipe("trang-thai-la"))).toEqual({ ok: true, value: null });
    expect(mapGitlabEventDetailed(undefined, pipe("success")).ok).toBe(true);
    expect(mapGitlabEvent("pipeline", pipe("success"))).not.toBeNull();
  });
  it("KHÔNG rò thông điệp commit, tên/email", () => {
    const s = JSON.stringify(mapGitlabEvent("Pipeline Hook", pipe("failed")));
    for (const leak of ["THÔNG ĐIỆP", "Người Bí Mật", "bi-mat", "Tác Giả", "example.com", "@"]) expect(s).not.toContain(leak);
  });
  it("payload thiếu/sai kiểu → bad_schema, không ném", () => {
    const cases: unknown[] = [null, 5, "s", [], {}, { object_kind: "pipeline" }, pipe("running", {}, { project: undefined }), pipe("running", {}, { project: { path_with_namespace: 7 } }),
      pipe("running", {}, { project: { path_with_namespace: "a b/c" } }), pipe("running", { id: "x" }), pipe("running", { id: undefined }), pipe("running", { id: 0 }), pipe("running", { id: 1e30 })];
    for (const p of cases) {
      let r: ReturnType<typeof mapGitlabEventDetailed> | undefined;
      expect(() => { r = mapGitlabEventDetailed("Pipeline Hook", p); }).not.toThrow();
      expect(r!.ok === false && r!.error.code === "bad_schema", JSON.stringify(p)?.slice(0, 80)).toBe(true);
      expect(mapGitlabEvent("Pipeline Hook", p)).toBeNull();
    }
  });
  it("văn bản khổng lồ / __proto__ vẫn ra đầu ra hợp lệ", () => {
    const i = mapGitlabEvent("Pipeline Hook", pipe("running", { ref: "r".repeat(1e6), name: "<b>" + "n".repeat(1e6) }))!;
    expect(checkInput(i)).toEqual([]);
    const evil = JSON.parse('{"__proto__":{"object_attributes":{"id":1,"status":"running"},"project":{"path_with_namespace":"a/b"}}}');
    expect(mapGitlabEventDetailed("Pipeline Hook", evil).ok).toBe(false);
  });
});
