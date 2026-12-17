/**
 * Contract test: tài liệu `docs/live-activity-api.md` khớp hợp đồng (m9-types.ts) và hành vi THẬT của validator.
 * Ví dụ JSON trong tài liệu được trích bằng mã từ khối ```json có chú thích `<!-- contract:… -->`.
 */
import { describe, expect, it } from "vitest";
import { validateActivity } from "../../src/core/la-schema";
import { validateManifest } from "../../src/core/la-manifest";
import { LA_ERROR_HTTP, LA_KINDS, LA_LIMITS, LA_PERMISSIONS, LA_PRIORITIES, LA_PRIVACY, LA_ROUTES, LA_TONES } from "../../src/core/m9-types";
import { DOC_API, DOC_INTEGRATIONS, EXAMPLES, GRANTS_ALL, M9_TYPES, NOW, ROOT, SOURCE, backticked, extractBlocks, read, rel, section, tableRows, walk } from "./helpers";

const doc = read(DOC_API);
const types = read(M9_TYPES);
const blocks = extractBlocks(doc);

describe("ví dụ JSON trong tài liệu", () => {
  const valid = blocks.filter((b) => b.tag === "valid");
  const invalid = blocks.filter((b) => b.tag.startsWith("invalid:"));

  it("có ví dụ hợp lệ cho đủ 5 kind và ví dụ không hợp lệ cho các mã chính", () => {
    const kinds = new Set(valid.map((b) => (JSON.parse(b.json) as { kind: string }).kind));
    for (const k of LA_KINDS) expect(kinds.has(k), `thiếu ví dụ kind ${k}`).toBe(true);
    const codes = new Set(invalid.map((b) => b.tag.split(":")[1]));
    for (const c of ["bad_schema", "unsupported_version", "bad_icon"]) expect(codes.has(c), c).toBe(true);
  });

  for (const b of valid) {
    it(`dòng ${b.line}: ví dụ hợp lệ qua validator`, () => {
      const input: unknown = JSON.parse(b.json);
      const r = validateActivity(input, { source: SOURCE, now: NOW, grants: GRANTS_ALL });
      expect(r.ok, r.ok ? "" : `${r.error.code} ${r.error.field ?? ""}`).toBe(true);
      // cũng phải hợp lệ khi chỉ có quyền ghi (actions/priority bị hạ, không lỗi)
      const r2 = validateActivity(input, { source: SOURCE, now: NOW, grants: ["liveActivity.write"] });
      expect(r2.ok).toBe(true);
      if (r2.ok) {
        expect(r2.value.actions).toEqual([]);
        expect(r2.value.priority).not.toBe("high");
      }
      // và tuyệt đối không hợp lệ nếu thiếu quyền ghi
      const r3 = validateActivity(input, { source: SOURCE, now: NOW, grants: [] });
      expect(!r3.ok && r3.error.code).toBe("forbidden");
    });
  }

  for (const b of invalid) {
    it(`dòng ${b.line}: ví dụ không hợp lệ (${b.tag}) bị từ chối đúng mã`, () => {
      const [, code, field] = b.tag.split(":");
      expect(Object.keys(LA_ERROR_HTTP)).toContain(code);
      const r = validateActivity(JSON.parse(b.json), { source: SOURCE, now: NOW, grants: GRANTS_ALL });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(code);
      if (field) expect(r.error.field).toBe(field);
    });
  }

  it("manifest mẫu trong tài liệu: hợp lệ qua validateManifest; manifest sai bị từ chối", () => {
    const ok = blocks.filter((b) => b.tag === "manifest-valid");
    const bad = blocks.filter((b) => b.tag.startsWith("manifest-invalid:"));
    expect(ok.length).toBeGreaterThan(0);
    expect(bad.length).toBeGreaterThan(0);
    for (const b of ok) expect(validateManifest(b.json).ok).toBe(true);
    for (const b of bad) {
      const r = validateManifest(b.json);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe(b.tag.split(":")[1]);
    }
  });

  it("thông điệp WebSocket trong tài liệu dùng đúng `type` của m9-types.ts, và `push` mang activity hợp lệ", () => {
    const grab = (name: string): string[] => {
      const m = new RegExp(`export type ${name} =([\\s\\S]*?);\\n`).exec(types);
      if (!m) throw new Error(`không thấy ${name}`);
      return [...(m[1] as string).matchAll(/type: "(\w+)"/g)].map((x) => x[1] as string);
    };
    const clientTypes = grab("LaWsClientMsg");
    const serverTypes = grab("LaWsServerMsg");
    const client = blocks.filter((b) => b.tag === "ws-client").map((b) => JSON.parse(b.json) as { type: string; activity?: unknown });
    const server = blocks.filter((b) => b.tag === "ws-server").map((b) => JSON.parse(b.json) as { type: string; error?: { code: string } });
    expect(new Set(client.map((m) => m.type))).toEqual(new Set(clientTypes));
    expect(new Set(server.map((m) => m.type))).toEqual(new Set(serverTypes));
    for (const m of client) {
      if (m.type === "push") expect(validateActivity(m.activity, { source: SOURCE, now: NOW, grants: GRANTS_ALL }).ok).toBe(true);
    }
    for (const m of server) if (m.error) expect(Object.keys(LA_ERROR_HTTP)).toContain(m.error.code);
  });
});

describe("bảng trong tài liệu khớp hợp đồng", () => {
  it("bảng mã lỗi ↔ HTTP khớp LA_ERROR_HTTP (đủ và đúng)", () => {
    const rows = tableRows(section(doc, "errors"));
    const got: Record<string, number> = {};
    for (const r of rows) got[backticked(r[0] as string)[0] as string] = Number(r[1]);
    expect(got).toEqual({ ...LA_ERROR_HTTP });
    for (const r of rows) {
      expect((r[2] ?? "").length, `thiếu ý nghĩa: ${r[0]}`).toBeGreaterThan(5);
      expect((r[3] ?? "").length, `thiếu cách khắc phục: ${r[0]}`).toBeGreaterThan(5);
    }
  });

  it("bảng giới hạn khớp LA_LIMITS (đủ khóa, đúng giá trị)", () => {
    const rows = tableRows(section(doc, "limits"));
    const got: Record<string, number> = {};
    for (const r of rows) got[backticked(r[0] as string)[0] as string] = Number(String(r[1]).replace(/[^\d]/g, ""));
    expect(got).toEqual({ ...LA_LIMITS });
  });

  it("bảng trường: đúng tập khóa của LiveActivityInput trong m9-types.ts", () => {
    const m = /export interface LiveActivityInput \{([\s\S]*?)\n\}/.exec(types);
    expect(m).not.toBeNull();
    const declared = [...(m![1] as string).matchAll(/^\s{2}(\w+)\??:/gm)].map((x) => x[1] as string);
    const rows = tableRows(section(doc, "fields"));
    const documented = rows.map((r) => backticked(r[0] as string)[0] as string);
    expect(new Set(documented)).toEqual(new Set(declared));
    expect(documented.length).toBe(new Set(documented).size);
  });

  it("giá trị liệt kê trong bảng trường khớp LA_KINDS/LA_PRIORITIES/LA_TONES/LA_PRIVACY", () => {
    const rows = tableRows(section(doc, "fields"));
    const names = new Set(rows.map((r) => backticked(r[0] as string)[0] as string));
    const valuesOf = (field: string, allowed: readonly string[]): Set<string> => {
      const r = rows.find((x) => x[0] === `\`${field}\``) as string[];
      return new Set(backticked(r.slice(1).join(" ")).filter((t) => (allowed.includes(t) || !names.has(t)) && !t.includes(".") && /^[a-z]+$/.test(t)));
    };
    expect(valuesOf("kind", LA_KINDS)).toEqual(new Set(LA_KINDS));
    expect(valuesOf("priority", LA_PRIORITIES)).toEqual(new Set(LA_PRIORITIES));
    expect(valuesOf("tone", LA_TONES)).toEqual(new Set(LA_TONES));
    expect(valuesOf("privacy", LA_PRIVACY)).toEqual(new Set(LA_PRIVACY));
  });

  it("tiêu đề các kind (### 5.x `kind`) là đúng tập LA_KINDS", () => {
    const heads = [...doc.matchAll(/^### 5\.\d+ `(\w+)`/gm)].map((m) => m[1] as string);
    expect(new Set(heads)).toEqual(new Set(LA_KINDS));
  });

  it("bảng route khớp LA_ROUTES; mọi `METHOD /v1/...` nhắc trong tài liệu tồn tại", () => {
    const routes = Object.values(LA_ROUTES) as string[];
    const rows = tableRows(section(doc, "routes"));
    expect(rows.map((r) => backticked(r[0] as string)[0]).sort()).toEqual([...routes].sort());
    const mentioned = [...doc.matchAll(/\b(GET|POST|DELETE|PUT|PATCH) (\/v1\/[A-Za-z0-9/:_.-]*)/g)].map((m) => `${m[1]} ${(m[2] as string).replace(/\/$/, "").replace(/\/(?:<id>|[a-z0-9-]+)$/, (x) => x)}`);
    const normalize = (s: string): string => s.replace(/\/<[a-z]+>$/, "/:id");
    const known = new Set(routes.map((r) => r.replace(/:provider$/, "").replace(/:id$/, "")));
    for (const mnt of mentioned) {
      const base = normalize(mnt).replace(/\/(:id)?$/, "");
      const ok = [...known].some((k) => base === k.replace(/\/$/, "") || base.startsWith(k));
      expect(ok, `route không có trong LA_ROUTES: ${mnt}`).toBe(true);
    }
  });

  it("bảng quyền: đúng tập LA_PERMISSIONS; mọi tên quyền kiểu `a.b` nhắc trong tài liệu là quyền thật", () => {
    const start = doc.indexOf("## 12. Quyền");
    const end = doc.indexOf("## 13.");
    const rows = tableRows(doc.slice(start, end));
    expect(new Set(rows.map((r) => backticked(r[0] as string)[0]))).toEqual(new Set(LA_PERMISSIONS));
    const prefixes = new Set(LA_PERMISSIONS.map((p) => p.split(".")[0]).filter((p) => p !== (p as string)));
    const dotted = [...new Set(backticked(doc).filter((t) => /^[A-Za-z]+\.[A-Za-z]+$/.test(t)))];
    for (const t of dotted) {
      if (prefixes.has(t.split(".")[0])) expect(LA_PERMISSIONS as readonly string[], `quyền không tồn tại: ${t}`).toContain(t);
    }
    // quyền nhạy cảm được ghi rõ
    for (const p of ["network", "actions.callback", "priority.high", "notifications.write"]) {
      const row = rows.find((r) => r[0] === `\`${p}\``) as string[];
      expect(row[1], p).toMatch(/nhạy cảm/);
    }
  });
});

describe("an toàn tài liệu và ví dụ", () => {
  const files = [DOC_API, ...walk(DOC_INTEGRATIONS), ...walk(EXAMPLES)];

  it("không chứa token thật (mẫu `ail_` + chuỗi dài)", () => {
    for (const f of files) expect(read(f), rel(f)).not.toMatch(/ail_[A-Za-z0-9_-]{12,}/);
  });

  it("ví dụ chỉ dùng host 127.0.0.1 và đọc token từ ISLAND_TOKEN", () => {
    for (const f of walk(EXAMPLES)) {
      const src = read(f);
      expect(src, rel(f)).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)[A-Za-z0-9]/);
      expect(src, rel(f)).not.toMatch(/\bwss?:\/\/(?!127\.0\.0\.1)[A-Za-z0-9]/);
      if (/push.py$/.test(f)) expect(src).toContain('HOST = "127.0.0.1"');
      if (/push\.(sh|ps1|py|mjs)$|ws-client\.mjs$|simulate\.mjs$/.test(f)) {
        expect(src, rel(f)).toContain("ISLAND_TOKEN");
        expect(src, rel(f)).toContain("ISLAND_PORT");
        expect(src, rel(f)).toContain("47841");
      }
    }
  });

  it("tài liệu không gợi ý đặt token trong URL hay tham số dòng lệnh", () => {
    expect(doc).not.toMatch(/\?token=/);
    expect(doc).not.toMatch(/--token\s+ail_/);
    expect(doc).toMatch(/Không\*\* nhận token trong URL|không\*\* nhận token trong URL|\*\*Không\*\* nhận token trong URL/);
  });

  it("tài liệu nhắc đủ các chủ đề bắt buộc (13.5)", () => {
    for (const needle of ["Giới hạn đã biết", "Bảng mã lỗi", "Phiên bản API", "127.0.0.1", "SHA-256", "island://", "WebSocket", "Invoke-RestMethod", "urllib", "fetch", "curl", "island push", "dữ liệu thuần", "island help"]) {
      expect(doc, needle).toContain(needle);
    }
    expect(doc).toMatch(/không chạy mã của plugin/i);
    expect(doc).toMatch(/cách ly tiến trình/);
    expect(doc).toMatch(/không CORS/i);
  });

  it("tài liệu tích hợp: mỗi connector có một tệp, nhắc đúng tên trường cài đặt và quyền tối thiểu", () => {
    const expectFields: Record<string, string[]> = {
      "ci.md": ["enabled", "github", "gitlab"],
      "downloads.md": ["enabled", "dir"],
      "obs.md": ["enabled", "host", "port"],
      "home-assistant.md": ["enabled", "url", "entities"],
      "jira.md": ["enabled", "baseUrl", "email", "jql", "pollMin"],
      "linear.md": ["enabled", "pollMin"],
    };
    for (const [f, fields] of Object.entries(expectFields)) {
      const src = read(`${DOC_INTEGRATIONS}/${f}`);
      for (const k of fields) expect(src, `${f}: ${k}`).toContain(`\`${k}\``);
      expect(src, f).toMatch(/Gỡ/);
      expect(src, f).toMatch(/Giới hạn/);
    }
    expect(read(`${DOC_INTEGRATIONS}/ci.md`)).toMatch(/không thể tới `127\.0\.0\.1`/);
    expect(read(`${DOC_INTEGRATIONS}/ci.md`)).toMatch(/runner tự lưu trữ/i);
    for (const f of ["jira.md", "linear.md", "home-assistant.md"]) expect(read(`${DOC_INTEGRATIONS}/${f}`), f).toMatch(/chỉ (có quyền )?\*{0,2}đọc|Read/);
    void ROOT;
  });
});
