import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_REMOTE_ENVS } from "../../src/core/agent-types";
import { createEnvStore, EnvStoreError, TOKEN_PREFIX, type EnvStoreFs } from "../../src/main/remote/env-store";

/** Bộ sinh ngẫu nhiên xác định (test) — KHÔNG dùng cho sản phẩm. */
function detRandom(seed = 1) {
  let s = seed >>> 0;
  return (n: number) => Buffer.from(Array.from({ length: n }, () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s >>> 24; }));
}
function memFs(): EnvStoreFs & { files: Map<string, string>; modes: Map<string, number | undefined> } {
  const files = new Map<string, string>();
  const modes = new Map<string, number | undefined>();
  return {
    files, modes,
    existsSync: (f) => files.has(f),
    readFileSync: (f) => { const v = files.get(f); if (v === undefined) throw new Error("ENOENT"); return v; },
    writeFileSync: (f, d, o) => { files.set(f, d); modes.set(f, o?.mode); },
    renameSync: (a, b) => { const v = files.get(a); if (v === undefined) throw new Error("ENOENT"); files.set(b, v); files.delete(a); modes.set(b, modes.get(a)); },
    mkdirSync: () => undefined,
  };
}
const FILE = "/data/remote-envs.json";

describe("env-store: tạo và xác thực", () => {
  it("create: token ≥ 256 bit, chỉ trả một lần; list/get KHÔNG có băm/token/muối", () => {
    const fs = memFs();
    const st = createEnvStore({ file: FILE, fs, now: () => 1000, random: detRandom() });
    const { env, token } = st.create("wsl", "WSL: Ubuntu");
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(Buffer.from(token.slice(TOKEN_PREFIX.length), "base64url")).toHaveLength(32);
    expect(env).toEqual({ id: env.id, kind: "wsl", label: "WSL: Ubuntu", createdAt: 1000 });
    for (const x of [st.list(), st.get(env.id)]) {
      const j = JSON.stringify(x);
      expect(j).not.toContain("hash");
      expect(j).not.toContain("salt");
      expect(j).not.toContain(token);
    }
  });

  it("đĩa chỉ giữ băm SHA-256 + muối: không có token gốc ở bất kỳ đâu, tệp ghi quyền 600", () => {
    const fs = memFs();
    const st = createEnvStore({ file: FILE, fs, random: detRandom(7) });
    const { token } = st.create("ssh", "ssh: máy-chủ");
    const disk = fs.files.get(FILE)!;
    expect(disk).not.toContain(token);
    expect(disk).not.toContain(token.slice(TOKEN_PREFIX.length));
    const row = JSON.parse(disk).envs[0];
    expect(row.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(fs.modes.get(FILE)).toBe(0o600);
    expect([...fs.files.keys()].some((k) => k.endsWith(".tmp"))).toBe(false); // ghi tạm rồi đổi tên
  });

  it("verify: đúng token → env; sai, rỗng, kiểu lạ, token của môi trường khác, envId lạ → null", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(3) });
    const a = st.create("wsl", "A");
    const b = st.create("container", "B");
    expect(st.verify(a.env.id, a.token)?.label).toBe("A");
    expect(st.verify(b.env.id, b.token)?.label).toBe("B");
    expect(st.verify(a.env.id, b.token)).toBeNull();
    expect(st.verify(a.env.id, a.token + "x")).toBeNull();
    expect(st.verify(a.env.id, a.token.slice(0, -1))).toBeNull();
    expect(st.verify(a.env.id, "")).toBeNull();
    expect(st.verify("không-có", a.token)).toBeNull();
    for (const v of [undefined, null, 5, {}, [], "x".repeat(10_000)]) {
      expect(st.verify(a.env.id, v)).toBeNull();
      expect(st.verify(v, a.token)).toBeNull();
    }
  });

  it("thu hồi: token cũ không còn dùng được, bản ghi vẫn hiện 'đã thu hồi', thu hồi lại trả false", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(4) });
    const { env, token } = st.create("wsl", "A");
    expect(st.revoke(env.id)).toBe(true);
    expect(st.verify(env.id, token)).toBeNull();
    expect(st.list()[0]).toMatchObject({ id: env.id, revoked: true });
    expect(st.revoke(env.id)).toBe(false);
    expect(st.revoke("lạ")).toBe(false);
    expect(st.remove(env.id)).toBe(true); // xóa hẳn bản đã thu hồi
    expect(st.list()).toEqual([]);
    expect(st.remove(env.id)).toBe(false);
  });

  it("remove không xóa môi trường đang dùng", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(5) });
    const { env } = st.create("wsl", "A");
    expect(st.remove(env.id)).toBe(false);
    expect(st.list()).toHaveLength(1);
  });

  it("nhãn: làm sạch (≤ 40, bỏ điều khiển), rỗng → mặc định theo loại; id/token không trùng", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(6) });
    expect(st.create("wsl", "x\u202e\n" + "y".repeat(80)).env.label).toHaveLength(40);
    expect(st.create("ssh", "   ").env.label).toBe("ssh");
    expect(st.create("container", undefined).env.label).toBe("container");
    const ids = st.list().map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((i) => /^[A-Za-z0-9_-]{1,64}$/.test(i))).toBe(true);
  });

  it("loại sai → EnvStoreError('kind'); vượt trần → EnvStoreError('limit'); thu hồi mở lại chỗ", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(8) });
    expect(() => st.create("vm" as never, "x")).toThrow(EnvStoreError);
    const first = st.create("wsl", "0");
    for (let i = 1; i < MAX_REMOTE_ENVS; i++) st.create("wsl", String(i));
    try { st.create("wsl", "thừa"); expect.unreachable(); } catch (e) { expect((e as EnvStoreError).code).toBe("limit"); }
    st.revoke(first.env.id);
    expect(() => st.create("wsl", "ok")).not.toThrow();
    expect(st.list().filter((e) => !e.revoked)).toHaveLength(MAX_REMOTE_ENVS);
  });

  it("nhiều bản đã thu hồi không làm kho phình vô hạn", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(9) });
    for (let i = 0; i < MAX_REMOTE_ENVS * 5; i++) { const { env } = st.create("ssh", "n" + i); st.revoke(env.id); }
    expect(st.list().length).toBeLessThanOrEqual(MAX_REMOTE_ENVS * 3);
  });
});

describe("env-store: touch (ghi thưa) và nạp lại", () => {
  it("touch cập nhật lastSeenAt ngay trong RAM nhưng chỉ ghi đĩa sau khoảng giãn cách; flush ghi bù", () => {
    const fs = memFs();
    let t = 1_000_000;
    const st = createEnvStore({ file: FILE, fs, now: () => t, random: detRandom(10), touchFlushMs: 60_000 });
    const { env } = st.create("wsl", "A");
    st.touch(env.id, t + 1000); // lần đầu: lastWrite = lúc tạo → trong khoảng giãn cách
    expect(st.get(env.id)?.lastSeenAt).toBe(t + 1000);
    expect(JSON.parse(fs.files.get(FILE)!).envs[0].lastSeenAt).toBeUndefined();
    st.touch(env.id, t + 2000);
    expect(JSON.parse(fs.files.get(FILE)!).envs[0].lastSeenAt).toBeUndefined();
    t += 61_000;
    st.touch(env.id, t);
    expect(JSON.parse(fs.files.get(FILE)!).envs[0].lastSeenAt).toBe(t);
    st.touch(env.id, t + 5);
    st.flush();
    expect(JSON.parse(fs.files.get(FILE)!).envs[0].lastSeenAt).toBe(t + 5);
  });
  it("touch không lùi thời gian, bỏ qua môi trường lạ/đã thu hồi", () => {
    const st = createEnvStore({ file: FILE, fs: memFs(), random: detRandom(11) });
    const { env } = st.create("wsl", "A");
    st.touch(env.id, 500);
    st.touch(env.id, 100);
    expect(st.get(env.id)?.lastSeenAt).toBe(500);
    st.touch("lạ", 1);
    st.revoke(env.id);
    st.touch(env.id, 900);
    expect(st.get(env.id)?.lastSeenAt).toBe(500);
  });
  it("mở lại từ đĩa: giữ nguyên env, token cũ vẫn xác thực; thu hồi được lưu", () => {
    const fs = memFs();
    const a = createEnvStore({ file: FILE, fs, random: detRandom(12) });
    const x = a.create("wsl", "A");
    const y = a.create("ssh", "B");
    a.revoke(y.env.id);
    const b = createEnvStore({ file: FILE, fs });
    expect(b.verify(x.env.id, x.token)?.label).toBe("A");
    expect(b.verify(y.env.id, y.token)).toBeNull();
    expect(b.list().map((e) => [e.label, !!e.revoked])).toEqual([["A", false], ["B", true]]);
  });
  it("tệp hỏng/sai hình dạng: không ném lỗi, đổi tên giữ bản hỏng, bắt đầu rỗng; dòng xấu bị bỏ riêng", () => {
    for (const bad of ["{hỏng", "[]", "null", JSON.stringify({ envs: "x" })]) {
      const fs = memFs();
      fs.files.set(FILE, bad);
      const st = createEnvStore({ file: FILE, fs, now: () => 77 });
      expect(st.list()).toEqual([]);
      expect(fs.files.has(`${FILE}.corrupt-77`)).toBe(true);
    }
    const fs = memFs();
    const good = createEnvStore({ file: FILE, fs, random: detRandom(13) });
    const { env } = good.create("wsl", "OK");
    const j = JSON.parse(fs.files.get(FILE)!);
    j.envs.push({ id: "../x", kind: "wsl", salt: "z", hash: "z" }, null, 5, { id: "ok2", kind: "zzz" });
    fs.files.set(FILE, JSON.stringify(j));
    expect(createEnvStore({ file: FILE, fs }).list().map((e) => e.id)).toEqual([env.id]);
  });
});

describe("env-store: đĩa thật", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-envs-")); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  it("ghi thật, nạp lại, không để tệp .tmp, token không nằm trong tệp", () => {
    const file = join(dir, "sub", "remote-envs.json");
    const a = createEnvStore({ file });
    const { env, token } = a.create("container", "docker dev");
    expect(existsSync(file)).toBe(true);
    expect(readdirSync(join(dir, "sub"))).toEqual(["remote-envs.json"]);
    expect(readFileSync(file, "utf8")).not.toContain(token);
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(createEnvStore({ file }).verify(env.id, token)?.label).toBe("docker dev");
    writeFileSync(file, "rác");
    expect(createEnvStore({ file }).list()).toEqual([]);
  });
});

describe("env-store: đĩa lỗi, tệp bị khóa", () => {
  it("thu hồi mà không ghi được đĩa: báo lỗi, token bị từ chối ngay; bấm thu hồi lại thì ghi được, mở lại app token vẫn chết", () => {
    const fs = memFs(); const st = createEnvStore({ file: FILE, fs, random: detRandom(3) });
    const { env, token } = st.create("ssh", "A");
    const write = fs.writeFileSync; fs.writeFileSync = () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); };
    expect(() => st.revoke(env.id)).toThrow();
    expect(st.verify(env.id, token)).toBeNull();
    fs.writeFileSync = write;
    expect(st.revoke(env.id)).toBe(true);
    expect(createEnvStore({ file: FILE, fs }).verify(env.id, token)).toBeNull();
    expect(st.revoke(env.id)).toBe(false);
  });
  it("tạo mà không ghi được đĩa: ném lỗi và không để lại môi trường ma", () => {
    const fs = memFs(); const st = createEnvStore({ file: FILE, fs, random: detRandom(4) });
    fs.writeFileSync = () => { throw Object.assign(new Error("full"), { code: "ENOSPC" }); };
    expect(() => st.create("ssh", "A")).toThrow(); expect(st.list()).toEqual([]);
  });
  it("tệp bị khóa lúc mở app: không coi là hỏng; khóa nhả thì token cũ dùng được, thêm mới không mất môi trường cũ", () => {
    const fs = memFs(); const { env, token } = createEnvStore({ file: FILE, fs, random: detRandom(5) }).create("wsl", "Cũ");
    const read = fs.readFileSync; const busy = () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }); };
    fs.readFileSync = busy; const st = createEnvStore({ file: FILE, fs, random: detRandom(6) });
    expect(st.verify(env.id, token)).toBeNull(); expect(() => st.create("ssh", "Mới")).toThrow();
    expect([...fs.files.keys()]).toEqual([FILE]);
    fs.readFileSync = read;
    expect(st.verify(env.id, token)?.label).toBe("Cũ"); st.create("ssh", "Mới");
    expect(createEnvStore({ file: FILE, fs }).list().map((e) => e.label)).toEqual(["Cũ", "Mới"]);
  });
});
