import * as nodeFs from "node:fs";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LA_DEFAULT_PORT } from "../../src/core/m9-types";
import { TOKEN, assertNoLeak, closedPort, json, makeHome, run, startServer } from "./helpers";
import type { FakeServer, RunResult } from "./helpers";

let home: ReturnType<typeof makeHome>;
let servers: FakeServer[];
const serve = async (h: Parameters<typeof startServer>[0]) => {
  const s = await startServer(h);
  servers.push(s);
  return s;
};
const all: RunResult[] = [];
const R = async (argv: string[], o: Parameters<typeof run>[1] = {}) => {
  const r = await run(argv, { home: home.dir, ...o });
  all.push(r);
  return r;
};
const cfgPath = () => join(home.dir, ".agent-island", "island-cli.json");
const writeCfg = (o: unknown) => {
  mkdirSync(join(home.dir, ".agent-island"), { recursive: true });
  writeFileSync(cfgPath(), typeof o === "string" ? o : JSON.stringify(o));
};
const ENV = { ISLAND_TOKEN: TOKEN };

beforeEach(() => {
  home = makeHome();
  servers = [];
  all.length = 0;
});
afterEach(async () => {
  assertNoLeak(...all); // mọi đầu ra của mọi test: không có token
  await Promise.all(servers.map((s) => s.close()));
  home.cleanup();
});

describe("island push: thành công", () => {
  it("gửi đúng method/đường dẫn/header/thân", async () => {
    const s = await serve((_q, res) => json(res, 200, { ok: true, id: "cli" }));
    const r = await R(["push", "--title", "Build", "--progress", "0.4", "--expires", "600", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(0);
    expect(r.out).toContain('Đã gửi activity "cli"');
    const q = s.requests[0]!;
    expect(q.method).toBe("POST");
    expect(q.url).toBe("/v1/activities");
    expect(q.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(q.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(q.body)).toEqual({ id: "cli", kind: "progress", title: "Build", progress: 0.4, expiresIn: 600 });
    expect(Number(q.headers["content-length"])).toBe(Buffer.byteLength(q.body));
  });

  it("--quiet im lặng, --json-output in JSON", async () => {
    const s = await serve((_q, res) => json(res, 201, {}));
    const base = ["push", "--title", "x", "--port", String(s.port)];
    const q = await R([...base, "--quiet"], { env: ENV });
    expect(q).toMatchObject({ code: 0, out: "", err: "" });
    const j = await R([...base, "--json-output"], { env: ENV });
    expect(JSON.parse(j.out)).toEqual({ ok: true, id: "cli", status: 201 });
  });

  it("--json - đọc stdin và gửi nguyên đối tượng", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const obj = { v: 1, id: "ext", kind: "list", title: "Từ stdin", expiresIn: 30, items: [{ label: "a", value: "b" }], thêm: true };
    const r = await R(["push", "--json", "-", "--port", String(s.port)], { env: ENV, stdin: JSON.stringify(obj) });
    expect(r.code).toBe(0);
    expect(JSON.parse(s.requests[0]!.body)).toEqual(obj);
  });

  it("--json - với stdin hỏng / quá lớn → mã 1, không gửi gì", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const bad = await R(["push", "--json", "-", "--port", String(s.port)], { env: ENV, stdin: "{khong" });
    expect(bad.code).toBe(1);
    const big = await R(["push", "--json", "-", "--port", String(s.port)], { env: ENV, stdin: "x".repeat(20000) });
    expect(big.code).toBe(1);
    expect(big.err).toMatch(/vượt quá/);
    expect(s.requests).toHaveLength(0);
  });

  it("--json inline quá lớn → mã 1 cục bộ", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const r = await R(["push", "--json", JSON.stringify({ id: "a", title: "y".repeat(17000) }), "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(1);
    expect(s.requests).toHaveLength(0);
  });
});

describe("island: lỗi từ máy chủ và mã thoát", () => {
  const cases: { status: number; body: unknown; exit: number; match: RegExp[] }[] = [
    { status: 401, body: { error: { code: "unauthorized", message: "Thiếu token" } }, exit: 4, match: [/Xác thực thất bại/, /401/, /unauthorized/, /island login/] },
    { status: 401, body: { error: { code: "revoked", message: "Token đã bị thu hồi" } }, exit: 4, match: [/revoked/, /thu hồi/] },
    { status: 403, body: { error: { code: "forbidden", message: "Thiếu quyền actions.callback" } }, exit: 4, match: [/Không đủ quyền/, /403/, /actions\.callback/] },
    { status: 422, body: { error: { code: "bad_schema", message: "Tiêu đề quá dài", field: "title" } }, exit: 3, match: [/422/, /bad_schema/, /Tiêu đề quá dài/, /trường: title/] },
    { status: 429, body: { error: { code: "rate_limited", message: "Quá nhanh", retryAfterSec: 2 } }, exit: 3, match: [/429/, /rate_limited/, /Thử lại sau 2 giây/] },
    { status: 413, body: { error: { code: "too_large", message: "Thân quá lớn" } }, exit: 3, match: [/413/, /too_large/] },
    { status: 500, body: { error: { code: "internal", message: "Lỗi nội bộ" } }, exit: 3, match: [/500/, /internal/] },
    { status: 503, body: { error: { code: "disabled", message: "Tắt" } }, exit: 3, match: [/503/, /disabled/, /Cài đặt/] },
    { status: 404, body: { code: "not_found", message: "Không thấy" }, exit: 3, match: [/not_found/, /Không thấy/] }, // dạng phẳng
  ];
  for (const c of cases) {
    it(`HTTP ${c.status} ${JSON.stringify(c.body).slice(0, 30)} → mã ${c.exit}`, async () => {
      const s = await serve((_q, res) => json(res, c.status, c.body));
      const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
      expect(r.code).toBe(c.exit);
      expect(r.out).toBe("");
      for (const m of c.match) expect(r.err).toMatch(m);
    });
  }

  it("429 lấy Retry-After từ header khi thân không có", async () => {
    const s = await serve((_q, res) => json(res, 429, { error: { code: "quota_exceeded", message: "đủ 5" } }, { "Retry-After": "7" }));
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/7 giây/);
  });

  it("thân lỗi không phải JSON vẫn cho mã đúng", async () => {
    const s = await serve((_q, res) => {
      res.writeHead(502);
      res.end("<html>bad gateway</html>");
    });
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/502/);
  });

  it("thông điệp máy chủ được làm sạch (không ANSI/điều khiển)", async () => {
    const s = await serve((_q, res) => json(res, 422, { error: { code: "bad_schema", message: "\x1b[31mĐỎ\x1b[0m\x07 và\nxuống dòng" } }));
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    // eslint-disable-next-line no-control-regex
    expect(r.err.replace(/\n$/, "")).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f]/);
    expect(r.err).not.toContain("[31m");
    expect(r.err).toContain("ĐỎ");
  });

  it("máy chủ lỡ dội token vào thông điệp lỗi → vẫn không lộ", async () => {
    const s = await serve((_q, res) => json(res, 401, { error: { code: "unauthorized", message: `token ${TOKEN} sai` } }));
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(4);
    expect(r.err).toContain("***");
    assertNoLeak(r);
  });

  it("--json-output: lỗi ra stderr dạng JSON", async () => {
    const s = await serve((_q, res) => json(res, 422, { error: { code: "bad_schema", message: "sai" } }));
    const r = await R(["push", "--title", "x", "--json-output", "--port", String(s.port)], { env: ENV });
    expect(r.out).toBe("");
    expect(JSON.parse(r.err)).toMatchObject({ ok: false, exit: 3, code: "bad_schema" });
  });

  it("phản hồi quá 64 KB → mã 3, không treo", async () => {
    const s = await serve((_q, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("x".repeat(200_000));
    });
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/64 KB/);
  });
});

describe("island: lỗi mạng → mã 2", () => {
  it("không ai nghe: hướng dẫn bật", async () => {
    const port = await closedPort();
    const r = await R(["push", "--title", "x", "--port", String(port)], { env: ENV });
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/127\.0\.0\.1/);
    expect(r.err).toMatch(/Cài đặt/);
    expect(r.err).toMatch(/mặc định TẮT/);
  });

  it("đóng kết nối ngay khi nhận request", async () => {
    const s = await serve((q) => q.socket.destroy());
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/đóng giữa chừng/);
  });

  it("đóng giữa chừng khi đang gửi thân phản hồi", async () => {
    const s = await serve((q, res) => {
      res.writeHead(200, { "Content-Length": "1000" });
      res.write("{");
      setTimeout(() => q.socket.destroy(), 20);
    });
    const r = await R(["list", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(2);
  });

  it("máy chủ treo: hết thời gian chờ, mã 2", async () => {
    const s = await serve(() => {});
    const t0 = Date.now();
    const r = await R(["push", "--title", "x", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/không phản hồi kịp/);
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it("lỗi mạng không in thông điệp thô của Node", async () => {
    const port = await closedPort();
    const r = await R(["ping", "--port", String(port)], { env: ENV });
    expect(r.err).not.toMatch(/connect ECONNREFUSED/);
  });
});

describe("island: kết nối (host, cổng, token)", () => {
  it("host luôn 127.0.0.1 và cổng mặc định LA_DEFAULT_PORT", async () => {
    const seen: { host?: unknown; port?: unknown }[] = [];
    const http = {
      request: ((opts: { host?: unknown; port?: unknown }) => {
        seen.push({ host: opts.host, port: opts.port });
        throw new Error("dừng ở đây");
      }) as never,
    };
    const r = await R(["ping"], { env: ENV, io: { http } });
    expect(r.code).toBe(2);
    expect(seen).toEqual([{ host: "127.0.0.1", port: LA_DEFAULT_PORT }]);
  });

  it("cổng: --port > ISLAND_PORT > tệp cấu hình", async () => {
    const good = await serve((_q, res) => json(res, 200, { ok: true }));
    const dead = String(await closedPort());
    writeCfg({ token: TOKEN, port: Number(dead) });
    // tệp cấu hình chết → lỗi mạng
    expect((await R(["ping"])).code).toBe(2);
    // ISLAND_PORT thắng tệp
    expect((await R(["ping"], { env: { ISLAND_PORT: String(good.port) } })).code).toBe(0);
    // --port thắng ISLAND_PORT
    expect((await R(["ping", "--port", String(good.port)], { env: { ISLAND_PORT: dead } })).code).toBe(0);
    expect((await R(["ping", "--port", dead], { env: { ISLAND_PORT: String(good.port) } })).code).toBe(2);
    // tệp cấu hình dùng được khi không có gì khác
    writeCfg({ token: TOKEN, port: good.port });
    expect((await R(["ping"])).code).toBe(0);
  });

  it("cổng sai → mã 1 (nêu nguồn)", async () => {
    expect((await R(["ping", "--port", "70000"])).code).toBe(1);
    const e = await R(["ping"], { env: { ISLAND_PORT: "abc" } });
    expect(e.code).toBe(1);
    expect(e.err).toMatch(/ISLAND_PORT/);
    writeCfg({ token: TOKEN, port: 0 });
    expect((await R(["ping"])).code).toBe(1);
  });

  it("token: ISLAND_TOKEN > tệp cấu hình", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const OTHER = "ail_fromconfigfile00000000000000000000000000000";
    writeCfg({ token: OTHER, port: s.port });
    await R(["push", "--title", "a"]);
    expect(s.requests[0]!.headers.authorization).toBe(`Bearer ${OTHER}`);
    await R(["push", "--title", "b"], { env: ENV });
    expect(s.requests[1]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    // ISLAND_TOKEN rỗng/khoảng trắng không che tệp
    await R(["push", "--title", "c"], { env: { ISLAND_TOKEN: "  " } });
    expect(s.requests[2]!.headers.authorization).toBe(`Bearer ${OTHER}`);
  });

  it("ISLAND_CONFIG và AGENT_ISLAND_HOME chỉ tệp cấu hình", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const alt = join(home.dir, "alt.json");
    writeFileSync(alt, JSON.stringify({ token: TOKEN, port: s.port }));
    expect((await R(["push", "--title", "a"], { env: { ISLAND_CONFIG: alt } })).code).toBe(0);
    const dd = join(home.dir, "data");
    mkdirSync(dd);
    writeFileSync(join(dd, "island-cli.json"), JSON.stringify({ token: TOKEN, port: s.port }));
    expect((await R(["push", "--title", "a"], { env: { AGENT_ISLAND_HOME: dd } })).code).toBe(0);
  });

  it("không có token → mã 4, không gửi request", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const r = await R(["push", "--title", "x", "--port", String(s.port)]);
    expect(r.code).toBe(4);
    expect(r.err).toMatch(/island login/);
    expect(r.err).toMatch(/ISLAND_TOKEN/);
    expect(s.requests).toHaveLength(0);
  });

  it("tệp cấu hình hỏng → mã 1, không trích nội dung (có thể chứa token)", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    writeCfg(`{"token": "${TOKEN}" kẹt dấu phẩy`);
    const r = await R(["push", "--title", "x", "--port", String(s.port)]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/không phải JSON hợp lệ/);
    expect(s.requests).toHaveLength(0);
    writeCfg("[]");
    expect((await R(["push", "--title", "x", "--port", String(s.port)])).code).toBe(1);
    writeCfg({ token: 5 });
    expect((await R(["push", "--title", "x", "--port", String(s.port)])).code).toBe(1);
  });

  it("--token bị từ chối ở mức runCli (mã 1) và không gửi gì", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    const r = await R(["push", "--title", "x", "--token", TOKEN, "--port", String(s.port)]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/island login/);
    expect(s.requests).toHaveLength(0);
  });
});

describe("island remove / list / ping", () => {
  it("remove: DELETE, id được mã hóa URL", async () => {
    const s = await serve((_q, res) => json(res, 200, { ok: true }));
    const r = await R(["remove", "ci/build #1", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(0);
    expect(s.requests[0]).toMatchObject({ method: "DELETE", url: "/v1/activities/ci%2Fbuild%20%231" });
    expect(s.requests[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(r.out).toContain("Đã gỡ");
  });

  it("remove: 404 → mã 3", async () => {
    const s = await serve((_q, res) => json(res, 404, { error: { code: "not_found", message: "Không có activity này" } }));
    const r = await R(["remove", "nope", "--port", String(s.port)], { env: ENV });
    expect(r.code).toBe(3);
    expect(r.err).toMatch(/not_found/);
  });

  const list = [
    { id: "cli", kind: "progress", title: "Build", progress: 0.4, expiresAt: 1_000_000 + 590_000 },
    { id: "dl", kind: "status", title: "Tải xuống" },
  ];
  it("list: bảng, --quiet chỉ id, --json-output thô, dạng {activities:[]}", async () => {
    const s = await serve((_q, res) => json(res, 200, { activities: list }));
    const t = await R(["list", "--port", String(s.port)], { env: ENV, io: { now: () => 1_000_000 } });
    expect(t.code).toBe(0);
    expect(t.out).toMatch(/ID\s+LOẠI\s+TIÊU ĐỀ/);
    expect(t.out).toMatch(/cli\s+progress\s+Build\s+40%\s+9m 50s/);
    expect(t.out).toMatch(/dl\s+status\s+Tải xuống/);
    expect((await R(["list", "-q", "--port", String(s.port)], { env: ENV })).out).toBe("cli\ndl\n");
    expect(JSON.parse((await R(["list", "--json-output", "--port", String(s.port)], { env: ENV })).out)).toEqual({ activities: list });
  });

  it("list: mảng trần và danh sách rỗng; thân sai dạng → mã 3", async () => {
    const a = await serve((_q, res) => json(res, 200, []));
    expect((await R(["list", "--port", String(a.port)], { env: ENV })).out).toMatch(/Không có activity/);
    const b = await serve((_q, res) => json(res, 200, { nope: 1 }));
    expect((await R(["list", "--port", String(b.port)], { env: ENV })).code).toBe(3);
    const c = await serve((_q, res) => json(res, 200, "text"));
    expect((await R(["list", "--port", String(c.port)], { env: ENV })).code).toBe(3);
  });

  it("ping: /v1/health, báo phiên bản; không có token vẫn chạy và không gửi Authorization", async () => {
    const s = await serve((_q, res) => json(res, 200, { ok: true, v: 1 }));
    const r = await R(["ping", "--port", String(s.port)]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/đang chạy tại 127\.0\.0\.1:\d+ \(API v1\)/);
    expect(s.requests[0]).toMatchObject({ method: "GET", url: "/v1/health" });
    expect(s.requests[0]!.headers.authorization).toBeUndefined();
    const j = await R(["ping", "--json-output", "--port", String(s.port)], { env: ENV });
    expect(JSON.parse(j.out)).toMatchObject({ ok: true, v: 1 });
    expect(s.requests[1]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("ping: máy chủ yêu cầu token → mã 4; không chạy → mã 2", async () => {
    const s = await serve((_q, res) => json(res, 401, { error: { code: "unauthorized", message: "cần token" } }));
    expect((await R(["ping", "--port", String(s.port)])).code).toBe(4);
    expect((await R(["ping", "--port", String(await closedPort())])).code).toBe(2);
  });
});

describe("island login", () => {
  const harden = () => {
    const calls: string[] = [];
    return { calls, fn: (p: string) => (calls.push(readFileSync(p, "utf8")), true) };
  };

  it("đọc token từ stdin, ghi tệp, KHÔNG in token, thu hẹp quyền TRƯỚC khi ghi token", async () => {
    const h = harden();
    const r = await R(["login"], { stdin: `${TOKEN}\r\n`, io: { hardenFile: h.fn } });
    expect(r.code).toBe(0);
    expect(r.out).toContain("Đã lưu token");
    expect(r.out + r.err).not.toContain(TOKEN);
    expect(JSON.parse(readFileSync(cfgPath(), "utf8"))).toEqual({ token: TOKEN });
    expect(h.calls).toEqual([""]); // lúc thu hẹp quyền, tệp còn rỗng
  });

  it("giữ cấu hình cũ, ghi --port, dùng được ngay sau đó", async () => {
    const s = await serve((_q, res) => json(res, 200, {}));
    writeCfg({ port: 1234, khac: "giữ" });
    expect((await R(["login", "--port", String(s.port)], { stdin: TOKEN })).code).toBe(0);
    expect(JSON.parse(readFileSync(cfgPath(), "utf8"))).toEqual({ port: s.port, khac: "giữ", token: TOKEN });
    expect((await R(["push", "--title", "x"])).code).toBe(0);
    expect(s.requests[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("chấp nhận BOM và dòng trống trước token", async () => {
    expect((await R(["login"], { stdin: `\uFEFF\n\n  ${TOKEN}  \n` })).code).toBe(0);
    expect(JSON.parse(readFileSync(cfgPath(), "utf8")).token).toBe(TOKEN);
  });

  it("token sai định dạng / rỗng → mã 1, không ghi tệp, không lặp lại đầu vào", async () => {
    const bad = await R(["login"], { stdin: "khong-phai-token-ZZLEAKCHECK\n" });
    expect(bad.code).toBe(1);
    expect(bad.err).not.toContain("ZZLEAKCHECK");
    expect((await R(["login"], { stdin: "" })).code).toBe(1);
    expect((await R(["login"], { stdin: "ail_ngan" })).code).toBe(1);
    expect(existsSync(cfgPath())).toBe(false);
  });

  it("token quá dài từ stdin → mã 1", async () => {
    expect((await R(["login"], { stdin: "ail_" + "a".repeat(5000) })).code).toBe(1);
  });

  it("không thu hẹp được quyền → cảnh báo (không có token), vẫn mã 0", async () => {
    const r = await R(["login"], { stdin: TOKEN, io: { hardenFile: () => false } });
    expect(r.code).toBe(0);
    expect(r.err).toMatch(/Cảnh báo/);
    expect(r.err).not.toContain(TOKEN);
  });

  it("tệp cũ hỏng bị ghi đè bằng tệp mới", async () => {
    writeCfg("{hỏng");
    expect((await R(["login"], { stdin: TOKEN })).code).toBe(0);
    expect(JSON.parse(readFileSync(cfgPath(), "utf8"))).toEqual({ token: TOKEN });
  });

  it("ghi lỗi → mã 1 không lộ token; --quiet im lặng; TTY dùng readSecret", async () => {
    const failFs = {
      ...nodeFs,
      writeFileSync: () => {
        throw new Error(`EACCES ${TOKEN}`);
      },
    } as never;
    const e = await R(["login"], { stdin: TOKEN, io: { fs: failFs } });
    expect(e.code).toBe(1);
    expect(e.err).toMatch(/Không ghi được/);
    const q = await R(["login", "-q"], { stdin: TOKEN });
    expect(q.out).toBe("");
    let prompted = "";
    const t = await R(["login"], { stdinTTY: true, io: { readSecret: async (p) => ((prompted = p), TOKEN) } });
    expect(t.code).toBe(0);
    expect(prompted).toMatch(/không hiện/);
    expect(JSON.parse(readFileSync(cfgPath(), "utf8")).token).toBe(TOKEN);
  });
});

describe("island: help / version / dùng sai", () => {
  it("help, version, không tham số → mã 0, ra stdout", async () => {
    for (const a of [["help"], ["--help"], []]) {
      const r = await R(a);
      expect(r).toMatchObject({ code: 0, err: "" });
      expect(r.out).toMatch(/island push/);
      expect(r.out).toMatch(/Mã thoát/);
      expect(r.out).toMatch(/KHÔNG nhận token/);
    }
    const v = await R(["version"]);
    expect(v.code).toBe(0);
    expect(v.out).toMatch(/^island \d+\.\d+\.\d+ \(Live Activity API v1\)/);
  });

  it("cú pháp sai → mã 1, lỗi ra stderr, stdout trống", async () => {
    for (const a of [["dance"], ["push"], ["push", "--title", "x", "--progress", "2"], ["remove"], ["list", "--nope"]]) {
      const r = await R(a, { env: ENV });
      expect(r.code).toBe(1);
      expect(r.out).toBe("");
      expect(r.err).toMatch(/^Lỗi: /);
    }
  });
});
