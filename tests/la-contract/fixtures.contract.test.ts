/**
 * Contract test API v1 (13.5): fixture JSON đóng băng chạy qua `validateActivity` THẬT.
 * Thay đổi làm hỏng test này = thay đổi phá vỡ tương thích ngược của plugin cũ.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validateActivity } from "../../src/core/la-schema";
import { LA_ERROR_HTTP, LA_KINDS, LA_PERMISSIONS, LA_PRIORITIES, LA_TONES, type LaErrorCode } from "../../src/core/m9-types";
import { FIXTURES, NOW, SOURCE, loadFixtures, read, type InvalidFixture, type ValidFixture } from "./helpers";
import { join } from "node:path";

const valid = loadFixtures<ValidFixture>("valid");
const invalid = loadFixtures<InvalidFixture>("invalid");

describe("fixture hợp lệ (API v1)", () => {
  it("có đủ độ phủ: đủ 5 kind, tối thiểu và đầy đủ, biên giới hạn", () => {
    expect(valid.length).toBeGreaterThanOrEqual(40);
    const kinds = new Set(valid.map((f) => (f.data.input as { kind?: string }).kind));
    for (const k of LA_KINDS) expect(kinds.has(k), `thiếu kind ${k}`).toBe(true);
    const names = valid.map((f) => f.name);
    for (const prefix of ["min-", "full-", "edge-", "perm-", "default-tone-", "tone-"]) expect(names.some((n) => n.startsWith(prefix)), prefix).toBe(true);
    for (const t of LA_TONES) expect(names).toContain(`tone-${t}`);
    for (const p of LA_PRIORITIES) expect(valid.some((f) => (f.data.input as { priority?: string }).priority === p), `priority ${p}`).toBe(true);
    expect(names).toContain("edge-size-4096");
  });

  for (const f of valid) {
    it(`${f.name}: ${f.data.description}`, () => {
      const r = validateActivity(f.data.input, { source: SOURCE, now: NOW, grants: f.data.grants });
      expect(r.ok, r.ok ? "" : `${r.error.code} ${r.error.field ?? ""}`).toBe(true);
      if (!r.ok) return;
      const { $absent, ...expected } = f.data.expect as Record<string, unknown> & { $absent?: string[] };
      expect(r.value).toMatchObject({ v: 1, source: SOURCE, createdAt: NOW, updatedAt: NOW, ...expected });
      const input = f.data.input as { expiresIn: number };
      expect(r.value.expiresAt).toBe(NOW + input.expiresIn * 1000);
      for (const k of $absent ?? []) expect(Object.prototype.hasOwnProperty.call(r.value, k), `không được có ${k}`).toBe(false);
      // Luôn có các trường chuẩn hóa và không rò trường lạ.
      expect(LA_PRIORITIES).toContain(r.value.priority);
      expect(Array.isArray(r.value.actions)).toBe(true);
    });
  }
});

describe("fixture KHÔNG hợp lệ (API v1)", () => {
  it("có độ phủ: các mã lỗi của validator và từng loại lỗi", () => {
    expect(invalid.length).toBeGreaterThanOrEqual(50);
    const codes = new Set(invalid.map((f) => f.data.code));
    for (const c of ["bad_schema", "bad_icon", "too_large", "unsupported_version", "forbidden"]) expect(codes.has(c), c).toBe(true);
    // mọi mã dùng trong fixture phải có trong bảng LA_ERROR_HTTP
    for (const c of codes) expect(Object.keys(LA_ERROR_HTTP)).toContain(c);
  });

  for (const f of invalid) {
    it(`${f.name}: ${f.data.description}`, () => {
      const r = validateActivity(f.data.input, { source: SOURCE, now: NOW, grants: f.data.grants });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(f.data.code as LaErrorCode);
      if (f.data.field !== undefined) expect(r.error.field).toBe(f.data.field);
      // Thông điệp lỗi KHÔNG chứa nội dung activity (cũng không chứa chuỗi của fixture).
      const msg = JSON.stringify(r.error);
      for (const probe of ["Tiêu đề", "<script>", "alert(1)", "http://x/y.png", "tomorrow"]) expect(msg.includes(probe)).toBe(false);
      expect(msg.length).toBeLessThan(400);
    });
  }
});

describe("tính tương thích", () => {
  it("quyền hợp lệ trong fixture đều có trong LA_PERMISSIONS", () => {
    for (const f of [...valid, ...invalid]) for (const g of f.data.grants) expect(LA_PERMISSIONS as readonly string[]).toContain(g);
  });

  it("cùng một đầu vào hợp lệ → cùng một kết quả (tính xác định)", () => {
    for (const f of valid) {
      const a = validateActivity(f.data.input, { source: SOURCE, now: NOW, grants: f.data.grants });
      const b = validateActivity(JSON.parse(JSON.stringify(f.data.input)), { source: SOURCE, now: NOW, grants: f.data.grants });
      expect(b).toEqual(a);
    }
  });

  it("chuẩn hóa là idempotent: kết quả (bỏ trường do máy chủ gán) nạp lại vẫn hợp lệ", () => {
    for (const f of valid) {
      const r = validateActivity(f.data.input, { source: SOURCE, now: NOW, grants: f.data.grants });
      if (!r.ok || f.name.startsWith("edge-size")) continue; // dạng chuẩn hóa dài hơn đầu vào (thêm v/tone/…), có thể vượt giới hạn kích thước
      const { source: _s, createdAt: _c, updatedAt: _u, expiresAt, icon, endsAt, ...rest } = r.value;
      void _s; void _c; void _u;
      if (icon && "svg" in icon) continue; // SVG nạp lại phải là chuỗi svg: kiểm riêng
      const again = validateActivity({ ...rest, ...(icon ? { icon: icon.name } : {}), ...(endsAt !== undefined ? { endsAt } : {}), expiresIn: Math.round((expiresAt - NOW) / 1000) }, { source: SOURCE, now: NOW, grants: f.data.grants });
      expect(again.ok, f.name).toBe(true);
      if (again.ok) expect(again.value).toEqual(r.value);
    }
  });
});

describe("đóng băng", () => {
  it("tổng kiểm của fixture khớp FROZEN.json (đổi fixture = phá vỡ tương thích; xem freeze.mjs)", () => {
    const frozen = JSON.parse(read(join(FIXTURES, "FROZEN.json"))) as Record<string, string>;
    const now: Record<string, string> = {};
    for (const [kind, list] of [["valid", valid], ["invalid", invalid]] as const) {
      for (const f of list) now[`${kind}/${f.name}.json`] = createHash("sha256").update(JSON.stringify(f.data), "utf8").digest("hex");
    }
    expect(Object.keys(now).sort()).toEqual(Object.keys(frozen).sort());
    for (const k of Object.keys(frozen)) expect(now[k], k).toBe(frozen[k]);
  });
});
