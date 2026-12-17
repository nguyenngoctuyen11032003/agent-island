import { describe, expect, it } from "vitest";
import { mapGithubEvent, mapGithubEventDetailed } from "../../src/core/lai-ci-github";
import { ciActivityId, cleanText } from "../../src/core/lai-ci-text";
import { LA_ID_RE } from "../../src/core/m9-types";
import { checkInput } from "./helpers";

const run = (action: string, extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  action,
  workflow_run: {
    id: 9876543210, name: "CI", head_branch: "main", status: "in_progress", conclusion: null, run_attempt: 1,
    head_commit: { message: "BÍ MẬT: sửa lỗi lương", author: { name: "Nguyen Van A", email: "a@example.com" } },
    actor: { login: "nguoi-dung-bi-mat", email: "x@example.com" },
    ...extra,
  },
  repository: { full_name: "octo/hello-world", private: false },
  sender: { login: "sender-secret" },
  ...over,
});

describe("mapGithubEvent: workflow_run", () => {
  it("requested / in_progress → progress không xác định, tone run, expiresIn 3600", () => {
    for (const a of ["requested", "in_progress"]) {
      const i = mapGithubEvent("workflow_run", run(a))!;
      expect(i.kind).toBe("progress");
      expect(i.progress).toBeNull();
      expect(i.tone).toBe("run");
      expect(i.expiresIn).toBe(3600);
      expect(i.subtitle).toBe("CI · main");
      expect(i.id).toBe("ci:github:octo.hello-world:9876543210");
      expect(i.privacy).toBe("public");
      expect(checkInput(i)).toEqual([]);
    }
  });
  it("completed theo từng conclusion", () => {
    const table: Array<[string | null, string, string]> = [
      ["success", "done", "Thành công"], ["failure", "danger", "Thất bại"], ["timed_out", "danger", "Quá thời gian"],
      ["startup_failure", "danger", "Không khởi động được"], ["cancelled", "warn", "Đã hủy"], ["skipped", "warn", "Bỏ qua"],
      ["action_required", "warn", "Cần xử lý"], ["stale", "warn", "Quá hạn"], ["neutral", "info", "Hoàn tất"], [null, "warn", "Kết thúc"], ["lạ", "warn", "Kết thúc"],
    ];
    for (const [c, tone, text] of table) {
      const i = mapGithubEvent("workflow_run", run("completed", { status: "completed", conclusion: c }))!;
      expect(i.kind, String(c)).toBe("status");
      expect(i.tone, String(c)).toBe(tone);
      expect(i.title.startsWith(text + " · "), i.title).toBe(true);
      expect(i.expiresIn).toBe(300);
      expect(checkInput(i)).toEqual([]);
    }
  });
  it("không có action: dùng workflow_run.status", () => {
    const p = run("x"); delete (p as Record<string, unknown>).action;
    expect(mapGithubEvent("workflow_run", p)!.tone).toBe("run");
    const q = run("x", { status: "completed", conclusion: "success" }); delete (q as Record<string, unknown>).action;
    expect(mapGithubEvent("workflow_run", q)!.tone).toBe("done");
  });
  it("sự kiện khác / action lạ → null (không lỗi)", () => {
    for (const ev of ["ping", "push", "pull_request", "workflow_job", "", "WORKFLOW_RUN"]) expect(mapGithubEventDetailed(ev, run("completed"))).toEqual({ ok: true, value: null });
    expect(mapGithubEventDetailed("workflow_run", run("queued_lạ"))).toEqual({ ok: true, value: null });
  });
  it("KHÔNG rò thông điệp commit, tên/email, URL", () => {
    const s = JSON.stringify(mapGithubEvent("workflow_run", run("completed", { conclusion: "failure" })));
    for (const leak of ["BÍ MẬT", "lương", "Nguyen Van A", "example.com", "nguoi-dung-bi-mat", "sender-secret", "@"]) expect(s).not.toContain(leak);
  });
  it("repo riêng tư hoặc thiếu thông tin → privacy private", () => {
    expect(mapGithubEvent("workflow_run", run("requested", {}, { repository: { full_name: "a/b", private: true } }))!.privacy).toBe("private");
    expect(mapGithubEvent("workflow_run", run("requested", {}, { repository: { full_name: "a/b" } }))!.privacy).toBe("private");
  });
  it("thiếu trường / sai kiểu → bad_schema, không ném", () => {
    const cases: unknown[] = [
      null, 1, "x", [], {}, { action: "completed" }, { action: "completed", workflow_run: "x" }, { action: "completed", workflow_run: [] },
      run("completed", {}, { repository: undefined }), run("completed", {}, { repository: { full_name: 5 } }), run("completed", {}, { repository: { full_name: "khong-co-gach" } }),
      run("completed", {}, { repository: { full_name: "a/b/c" } }), run("completed", {}, { repository: { full_name: "a b/c" } }),
      run("completed", { id: undefined }), run("completed", { id: "abc" }), run("completed", { id: -1 }), run("completed", { id: 1.5 }), run("completed", { id: 2 ** 60 }), run("completed", { id: { a: 1 } }),
    ];
    for (const p of cases) {
      let r: ReturnType<typeof mapGithubEventDetailed> | undefined;
      expect(() => { r = mapGithubEventDetailed("workflow_run", p); }).not.toThrow();
      expect(r!.ok === false && r!.error.code === "bad_schema", JSON.stringify(p)?.slice(0, 80)).toBe(true);
      expect(mapGithubEvent("workflow_run", p)).toBeNull();
    }
  });
  it("trường văn bản sai kiểu/khổng lồ/điều khiển được làm sạch và cắt", () => {
    const i = mapGithubEvent("workflow_run", run("requested", { name: "X".repeat(100_000) + "<script>", head_branch: "feat/\u202Eevil\u0000\n" + "b".repeat(500) }))!;
    expect(checkInput(i)).toEqual([]);
    expect(i.subtitle!.length).toBeLessThanOrEqual(200);
    expect(JSON.stringify(i)).not.toContain("<");
    const j = mapGithubEvent("workflow_run", run("requested", { name: 123, head_branch: { a: 1 } }))!;
    expect(j.subtitle).toBe("Workflow");
    const k = mapGithubEvent("workflow_run", run("requested", { name: "", head_branch: null }, { workflow: { name: "Tên khác" } }))!;
    expect(k.subtitle).toBe("Tên khác");
  });
  it("repo tên dài nhất vẫn cho title ≤ 120 và id hợp lệ", () => {
    const repo = `${"o".repeat(100)}/${"r".repeat(100)}`;
    const i = mapGithubEvent("workflow_run", run("completed", { id: "123456789012345678", conclusion: "success" }, { repository: { full_name: repo } }))!;
    expect(checkInput(i)).toEqual([]);
    expect(i.id.length).toBeLessThanOrEqual(64);
    expect(LA_ID_RE.test(i.id)).toBe(true);
  });
  it("__proto__ / constructor trong payload không được dùng", () => {
    const evil = JSON.parse('{"__proto__":{"action":"completed","workflow_run":{"id":1,"name":"x"},"repository":{"full_name":"a/b"}}}');
    expect(mapGithubEventDetailed("workflow_run", evil).ok).toBe(false);
    const evil2 = JSON.parse('{"action":"completed","workflow_run":{"id":5,"__proto__":{"name":"bi-tiem"},"constructor":{"name":"c"}},"repository":{"full_name":"a/b"}}');
    const i = mapGithubEvent("workflow_run", evil2)!;
    expect(i.subtitle).toBe("Workflow");
    expect(({} as Record<string, unknown>).action).toBeUndefined();
  });
  it("id ổn định theo (repo, run) và khác nhau giữa run/repo", () => {
    const a = mapGithubEvent("workflow_run", run("requested"))!.id, b = mapGithubEvent("workflow_run", run("completed", { conclusion: "success" }))!.id;
    expect(a).toBe(b);
    expect(mapGithubEvent("workflow_run", run("requested", { id: 2 }))!.id).not.toBe(a);
  });
});

describe("ciActivityId / cleanText", () => {
  it("luôn khớp LA_ID_RE và ≤ 64, kể cả tên lạ/dài; không đụng nhau khi bị cắt", () => {
    const names = ["a/b", "Octo-Org/repo.name_x", "é/ü", "a".repeat(100) + "/" + "b".repeat(100), "a".repeat(100) + "/" + "c".repeat(100), "x/<>", "-/-", "./."];
    const ids = names.map((n) => ciActivityId("github", n, "123456789012345678"));
    for (const id of ids) { expect(id).not.toBeNull(); expect(LA_ID_RE.test(id!)).toBe(true); expect(id!.length).toBeLessThanOrEqual(64); }
    expect(new Set(ids).size).toBe(names.length);
    expect(ciActivityId("github", "", "1")).toBeNull();
    expect(ciActivityId("github", "a/b", "1x")).toBeNull();
  });
  it("cleanText bỏ điều khiển, bidi, < >, surrogate lẻ, cắt theo điểm mã", () => {
    expect(cleanText("a\n\tb  \u202Ec\u200B<x>", 50)).toBe("a b cx");
    expect(cleanText("\ud800abc", 50)).toBe("abc");
    expect(cleanText(5, 10)).toBe("");
    const t = cleanText("😀".repeat(30), 10);
    expect(Array.from(t).length).toBe(10);
    expect(t.endsWith("…")).toBe(true);
    expect(cleanText("x".repeat(10_000_000), 5)).toBe("xxxx…");
  });
});
