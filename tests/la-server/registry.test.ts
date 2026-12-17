import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hashToken } from "../../src/core/la-token";
import { validateManifest } from "../../src/core/la-manifest";
import { createLaRegistry, LA_MAX_PLUGINS } from "../../src/main/la/registry";
import { WRITE } from "./helpers";

const dirs: string[] = [];
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "la-reg-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("registry", () => {
  it("tạo plugin: token trả một lần, đĩa chỉ có băm + tiền tố", () => {
    const f = join(tmp(), "la-plugins.json");
    const reg = createLaRegistry({ file: f });
    const c = reg.create({ name: "Công cụ Build", permissions: WRITE });
    if (!c.ok) throw new Error("x");
    expect(c.value.record.id).toBe("cong-cu-build");
    expect(c.value.token).toMatch(/^ail_[A-Za-z0-9_-]{43}$/);
    const disk = readFileSync(f, "utf8");
    expect(disk).not.toContain(c.value.token);
    expect(disk).toContain(hashToken(c.value.token));
    expect(c.value.record.tokenPrefix).toHaveLength(8);
    expect(readdirSync(join(f, ".."))).toEqual(["la-plugins.json"]); // không để lại tệp tạm
    if (process.platform !== "win32") expect(statSync(f).mode & 0o777).toBe(0o600);
    // tải lại
    const reg2 = createLaRegistry({ file: f });
    expect(reg2.authenticate(c.value.token).ok).toBe(true);
    expect(JSON.stringify(reg2.views(() => 0))).not.toContain("tokenHash");
  });
  it("tên trùng bị từ chối; tối đa 32 plugin; quyền/tên miền sai bị từ chối", () => {
    const reg = createLaRegistry();
    expect(reg.create({ name: "a b", permissions: [] }).ok).toBe(true);
    const dup = reg.create({ name: "A B", permissions: [] });
    expect(dup.ok).toBe(false);
    expect(reg.create({ name: "x", permissions: ["root" as never] }).ok).toBe(false);
    expect(reg.create({ name: "net", permissions: [], networkHosts: ["localhost"] }).ok).toBe(false);
    expect(reg.create({ name: "", permissions: [] }).ok).toBe(false);
    for (let i = 1; i < LA_MAX_PLUGINS; i++) expect(reg.create({ name: `plugin ${i}`, permissions: [] }).ok).toBe(true);
    const over = reg.create({ name: "one more", permissions: [] });
    expect(over.ok === false && over.error.code).toBe("quota_exceeded");
  });
  it("xoay token: token cũ vô hiệu ngay; thu hồi: không xác thực, không xoay, tên dùng lại được", () => {
    const reg = createLaRegistry();
    const c = reg.create({ name: "demo", permissions: WRITE });
    if (!c.ok) throw new Error("x");
    const old = c.value.token;
    const rot = reg.rotate("demo");
    if (!rot.ok) throw new Error("x");
    expect(reg.authenticate(old).ok).toBe(false);
    expect(reg.authenticate(rot.value.token).ok).toBe(true);
    expect(reg.revoke("demo").ok).toBe(true);
    expect(reg.authenticate(rot.value.token).ok).toBe(false);
    expect(reg.rotate("demo").ok).toBe(false);
    expect(reg.get("demo")?.tokenHash).toBe("");
    expect(reg.get("demo")?.revokedAt).toBeTypeOf("number");
    expect(reg.state(reg.get("demo")!)).toBe("revoked");
    expect(reg.setEnabled("demo", true).ok).toBe(false);
    expect(reg.create({ name: "demo", permissions: [] }).ok).toBe(true); // thay bản ghi đã thu hồi
    expect(reg.revoke("khong-co").ok).toBe(false);
  });
  it("hook: thu hồi/tắt/xoay/rút quyền gọi đúng lúc", () => {
    const reg = createLaRegistry();
    const ev: string[] = [];
    reg.setHooks({ onDeactivate: (id, w) => ev.push(`deact:${id}:${w}`), onRotate: (id) => ev.push(`rot:${id}`), onPermissionsLost: (id, l) => ev.push(`lost:${id}:${l.join("+")}`), onChange: () => ev.push("chg") });
    const c = reg.create({ name: "hk", permissions: ["liveActivity.write", "network"] });
    if (!c.ok) throw new Error("x");
    reg.setPermissions("hk", ["liveActivity.write"]);
    reg.setEnabled("hk", false);
    reg.setEnabled("hk", true);
    reg.rotate("hk");
    reg.revoke("hk");
    expect(ev.filter((e) => e !== "chg")).toEqual(["lost:hk:network", "deact:hk:disabled", "rot:hk", "deact:hk:revoked"]);
  });
  it("touch gộp ghi đĩa (không ghi mỗi request); flush ghi phần còn lại", () => {
    const f = join(tmp(), "p.json");
    let t = 1_000_000;
    const reg = createLaRegistry({ file: f, now: () => t });
    const c = reg.create({ name: "tc", permissions: WRITE });
    if (!c.ok) throw new Error("x");
    reg.touch("tc"); // lần đầu có thể ghi
    const first = JSON.parse(readFileSync(f, "utf8")).plugins[0].lastSeenAt as number;
    t += 5000; reg.touch("tc"); t += 5000; reg.touch("tc");
    expect(JSON.parse(readFileSync(f, "utf8")).plugins[0].lastSeenAt).toBe(first);
    expect(reg.get("tc")?.lastSeenAt).toBe(t);
    reg.flush();
    expect(JSON.parse(readFileSync(f, "utf8")).plugins[0].lastSeenAt).toBe(t);
    t += 61_000; reg.touch("tc");
    expect(JSON.parse(readFileSync(f, "utf8")).plugins[0].lastSeenAt).toBe(t);
  });
  it("tệp hỏng/bản ghi sai bị bỏ qua, không ném", () => {
    const f = join(tmp(), "p.json");
    writeFileSync(f, "{không phải json");
    expect(createLaRegistry({ file: f }).list()).toEqual([]);
    writeFileSync(f, JSON.stringify({ plugins: [{ id: "../x", name: "x" }, { id: "ok-id", name: "ok", tokenHash: "", createdAt: 1, enabled: true, permissions: ["bogus", "network"] }] }));
    const reg = createLaRegistry({ file: f });
    expect(reg.list().map((r) => r.id)).toEqual(["ok-id"]);
    expect(reg.get("ok-id")?.permissions).toEqual(["network"]);
  });
  it("nhập manifest: quyền nhạy cảm KHÔNG tự bật nếu chưa duyệt", () => {
    const reg = createLaRegistry();
    const m = validateManifest({ name: "ci-bridge", version: "1.0.0", author: "a", description: "d", permissions: ["liveActivity.write", "actions.callback", "network", "priority.high"], network: ["api.example.com"] });
    if (!m.ok) throw new Error(JSON.stringify(m.error));
    const c = reg.importManifest(m.value, ["actions.callback"]);
    if (!c.ok) throw new Error("x");
    expect(c.value.record.permissions.sort()).toEqual(["actions.callback", "liveActivity.write"]);
    expect(c.value.record.origin).toBe("manifest");
    expect(c.value.record.id).toBe("ci-bridge");
    expect(c.value.record.networkHosts).toEqual(["api.example.com"]);
    const none = createLaRegistry().importManifest(m.value, []);
    if (!none.ok) throw new Error("x");
    expect(none.value.record.permissions).toEqual(["liveActivity.write"]);
  });
  it("authenticate: sai hình dạng không ném", () => {
    const reg = createLaRegistry();
    for (const t of ["", "ail_", "x".repeat(10000), undefined as never, 5 as never]) expect(reg.authenticate(t).ok).toBe(false);
  });
});
