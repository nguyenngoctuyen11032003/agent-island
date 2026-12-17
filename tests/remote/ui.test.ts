// Giao diện M6-remote: dựng bằng react-dom/server (repo không có jsdom), trạng thái kiểm bằng store thuần + client giả, CSS/i18n/tương phản.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { RemoteEnv } from "../../src/core/agent-types";
import { MAX_REMOTE_ENVS } from "../../src/core/agent-types";
import type { CreateResult, RemoteStatus } from "../../src/core/remote-env";
import { LangContext } from "../../src/renderer/i18n";
import dict from "../../src/renderer/i18n/remote";
import { declOf, ratio } from "../agents/css-tokens";
import { createErrorText, listenerText, RemoteSectionView, SecretPanel, type RemoteSectionViewProps } from "../../src/renderer/remote/RemoteSection";
import { makeTr } from "../../src/renderer/remote/i18n";
import { createRemoteStore, initialState, lastSeenKey, type RemoteUiState } from "../../src/renderer/remote/store";
import { remoteClient, type RemoteClient } from "../../src/renderer/remote/client";

const NOW = 1_800_000_000_000;
const TOKEN = "aie_SECRETTOKEN_" + "k".repeat(27);
const env = (o: Partial<RemoteEnv> = {}): RemoteEnv => ({ id: "e1", kind: "wsl", label: "WSL: Ubuntu", createdAt: NOW - 1e6, ...o });
const status = (o: Partial<RemoteStatus> = {}): RemoteStatus => ({
  enabled: true, port: 47631,
  wsl: { setting: "auto", detected: "nat", declared: true, mode: "nat", source: "wslconfig", mismatch: false, configFound: true },
  listener: { state: "listening", address: "172.24.64.1", port: 47631, iface: "vEthernet (WSL)", cidr: "172.24.64.0/20" },
  candidates: [], envs: { total: 1, active: 1, revoked: 0 }, firewallCommand: "New-NetFirewallRule -DisplayName X", ...o,
});
const created = (o: object = {}): Extract<CreateResult, { ok: true }> => ({ ok: true, env: env(), token: TOKEN, script: "#!/usr/bin/env bash\necho SCRIPT_BODY", host: "172.24.64.1", firewallCommand: "New-NetFirewallRule -DisplayName FW", ...o });
const ui = (o: Partial<RemoteUiState> = {}): RemoteUiState => ({ ...initialState, load: "ready", status: status(), envs: [env()], ...o });

const noop = () => {};
const props = (o: Partial<RemoteSectionViewProps> = {}): RemoteSectionViewProps => ({
  lang: "vi", settings: { enabled: true, wslMode: "auto" }, onSettings: noop, ui: ui(), now: NOW, onRefresh: noop, onCreate: noop, onRevoke: noop, onDismissCreated: noop, onCopy: async () => true, ...o,
});
const render = (p: RemoteSectionViewProps) => renderToStaticMarkup(h(LangContext.Provider, { value: p.lang }, h(RemoteSectionView, p)));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

describe("RemoteSectionView: render", () => {
  it("mặc định TẮT: công tắc aria-checked=false; công tắc và chọn chế độ có nhãn truy cập", () => {
    const html = render(props({ settings: { enabled: false, wslMode: "auto" } }));
    expect(html).toMatch(/role="switch"[^>]*aria-checked="false"/);
    expect(html).toContain('aria-label="Bật môi trường từ xa"');
    expect(html).toContain('aria-label="Chế độ mạng WSL2"');
    expect(html).toContain('<option value="auto" selected');
  });
  it("hiện danh sách môi trường: nhãn, loại, lần cuối thấy, nút thu hồi có nhãn riêng; môi trường đã thu hồi không có nút", () => {
    const html = render(props({ ui: ui({ envs: [env({ lastSeenAt: NOW - 5 * 60_000 }), env({ id: "e2", kind: "ssh", label: "ssh: máy-chủ", revoked: true }), env({ id: "e3", kind: "container", label: "dev" })] }) }));
    const t = text(html);
    expect(t).toContain("WSL: Ubuntu");
    expect(t).toContain("Thấy 5 phút trước");
    expect(t).toContain("Chưa thấy hoạt động");
    expect(t).toContain("Đã thu hồi");
    expect(html.match(/class="rmt-b rmt-b-danger/g)).toHaveLength(2); // chỉ hai môi trường còn dùng
    expect(html).toContain('<ul class="rmt-list" aria-label="Môi trường đã tạo">');
  });
  it("nhãn môi trường độc hại bị thoát HTML (không chèn được thẻ)", () => {
    const html = render(props({ ui: ui({ envs: [env({ label: '<img src=x onerror=alert(1)>' })] }) }));
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
  it("rỗng, đang tải, lỗi (có nút Thử lại role=alert)", () => {
    expect(text(render(props({ ui: ui({ envs: [] }) })))).toContain("Chưa có môi trường nào.");
    expect(render(props({ ui: { ...initialState } }))).toContain('role="status"');
    const err = render(props({ ui: { ...initialState, load: "error" } }));
    expect(err).toContain('role="alert"');
    expect(text(err)).toContain("Thử lại");
  });
  it("trạng thái listener, chế độ phát hiện, cảnh báo ép khác, không hỗ trợ, lệnh tường lửa chỉ khi đang nghe", () => {
    const t = text(render(props()));
    expect(t).toContain("Đang nghe riêng tại 172.24.64.1:47631 (vEthernet (WSL))");
    expect(t).toContain("Phát hiện: NAT");
    expect(render(props())).toContain("New-NetFirewallRule");
    const off = render(props({ ui: ui({ status: status({ listener: { state: "off", reason: "not-needed" }, firewallCommand: undefined }) }) }));
    expect(text(off)).toContain("Không cần mở thêm cổng");
    expect(off).not.toContain("New-NetFirewallRule");
    const mm = text(render(props({ ui: ui({ status: status({ wsl: { setting: "nat", detected: "mirrored", declared: true, mode: "nat", source: "forced", mismatch: true, configFound: true } }) }) })));
    expect(mm).toContain("đang ép khác với .wslconfig (mirrored)");
    const un = render(props({ ui: ui({ status: status({ wsl: { setting: "auto", detected: "bridged", declared: true, mode: "unsupported", source: "wslconfig", mismatch: false, configFound: true } }) }) }));
    expect(un).toContain('role="alert"');
    expect(text(un)).toContain("không có cách nối an toàn");
  });
  it("tiếng Anh", () => {
    const t = text(render(props({ lang: "en" })));
    expect(t).toContain("Enable remote environments");
    expect(t).toContain("Listening privately on 172.24.64.1:47631");
    expect(t).toContain("Revoke");
  });
  it("biểu mẫu thêm môi trường có nhãn, maxLength 40, nút gửi; đang bận thì khóa và aria-busy", () => {
    const html = render(props());
    expect(html).toContain('maxLength="40"');
    expect(html).toMatch(/<button type="submit" class="rmt-b rmt-b-ok">Tạo và sinh kịch bản/);
    const busy = render(props({ ui: ui({ busy: true }) }));
    expect(busy).toMatch(/<button type="submit" class="rmt-b rmt-b-ok" disabled="" aria-busy="true">Đang tạo/);
    const err = render(props({ ui: ui({ createError: "limit" }) }));
    expect(text(err)).toContain(`Đã đủ ${MAX_REMOTE_ENVS} môi trường`);
  });
});

describe("khung bí mật hiện MỘT lần", () => {
  const panel = (c = created(), lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(SecretPanel, { lang, secret: c, onCopy: async () => true, onClose: noop })));
  it("hiện kịch bản + token + cảnh báo 'không hiện lại', nút sao chép có nhãn, nút 'đã lưu'", () => {
    const html = panel();
    const t = text(html);
    expect(t).toContain("chỉ hiện MỘT lần");
    expect(t).toContain("không thể hiện lại");
    expect(html).toContain("SCRIPT_BODY");
    expect(html).toContain(TOKEN);
    expect(html.match(/aria-label="Sao chép: /g)!.length).toBeGreaterThanOrEqual(3);
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-labelledby="rmt-secret-h"');
    expect(html).toContain('tabindex="-1"');
    expect(t).toContain("Tôi đã lưu, đóng");
    expect(html.match(/readOnly/g)!.length).toBeGreaterThanOrEqual(3);
    // mỗi ô nhập có <label for> khớp id
    for (const id of ["rmt-script", "rmt-token", "rmt-fw-created"]) expect(html).toContain(`for="${id}"`);
  });
  it("có lệnh ssh -R thì hiện ô riêng; tiếng Anh", () => {
    const html = panel(created({ sshCommand: "ssh -R 47631:127.0.0.1:47631 <u>@<h>" }), "en");
    expect(html).toContain('for="rmt-ssh"');
    expect(text(html)).toContain("shown only ONCE");
  });
  it("RemoteSectionView hiện khung khi có `created`, và KHÔNG chứa token khi không có", () => {
    expect(render(props({ ui: ui({ created: created() }) }))).toContain(TOKEN);
    const without = render(props());
    expect(without).not.toContain(TOKEN);
    expect(without).not.toContain("SCRIPT_BODY");
  });
});

function fakeClient(o: { create?: RemoteClient["create"]; failList?: boolean } = {}) {
  const calls: string[] = [];
  let envs: RemoteEnv[] = [];
  const c: RemoteClient = {
    status: async () => { calls.push("status"); if (o.failList) throw new Error("x"); return status(); },
    list: async () => { calls.push("list"); if (o.failList) throw new Error("x"); return envs; },
    create: o.create ?? (async (a) => { calls.push(`create:${a.kind}:${a.label}`); const e = env({ id: "n" + envs.length, kind: a.kind, label: a.label }); envs = [...envs, e]; return created({ env: e }); }),
    revoke: async (id) => { calls.push(`revoke:${id}`); envs = envs.map((e) => (e.id === id ? { ...e, revoked: true } : e)); return true; },
  };
  return { c, calls };
}

describe("store: tương tác với client giả", () => {
  it("refresh nạp trạng thái; lỗi lần đầu → 'error', lỗi sau khi đã có dữ liệu → giữ 'ready'", async () => {
    const { c } = fakeClient();
    const s = createRemoteStore(c);
    expect(s.get().load).toBe("loading");
    await s.refresh();
    expect(s.get()).toMatchObject({ load: "ready", envs: [] });
    const bad = createRemoteStore(fakeClient({ failList: true }).c);
    await bad.refresh();
    expect(bad.get().load).toBe("error");
    let fail = false;
    const flaky: RemoteClient = { ...fakeClient().c, status: async () => { if (fail) throw new Error("x"); return status(); } };
    const f = createRemoteStore(flaky);
    await f.refresh(); fail = true; await f.refresh();
    expect(f.get().load).toBe("ready");
  });
  it("create → created có token + kịch bản, danh sách được nạp lại; dismiss xóa token khỏi trạng thái", async () => {
    const { c, calls } = fakeClient();
    const s = createRemoteStore(c);
    expect(await s.create("ssh", "ssh: máy-chủ")).toBe(true);
    expect(calls).toContain("create:ssh:ssh: máy-chủ");
    expect(s.get().created?.token).toBe(TOKEN);
    expect(s.get().envs.map((e) => e.label)).toEqual(["ssh: máy-chủ"]);
    expect(s.get().busy).toBe(false);
    s.dismissCreated();
    expect(s.get().created).toBeNull();
    expect(JSON.stringify(s.get())).not.toContain(TOKEN); // token không còn ở đâu trong trạng thái
  });
  it("create lỗi (limit/wsl-unsupported/ném lỗi) → createError, không có created; bấm đúp khi đang bận bị bỏ qua", async () => {
    for (const r of [{ ok: false, error: "limit" }, { ok: false, error: "wsl-unsupported" }] as const) {
      const s = createRemoteStore(fakeClient({ create: async () => r }).c);
      expect(await s.create("wsl", "x")).toBe(false);
      expect(s.get()).toMatchObject({ createError: r.error, created: null, busy: false });
    }
    const t = createRemoteStore(fakeClient({ create: async () => { throw new Error("IPC"); } }).c);
    expect(await t.create("wsl", "x")).toBe(false);
    expect(t.get().createError).toBe("internal");
    let release: () => void = noop;
    let n = 0;
    const slow = createRemoteStore(fakeClient({ create: () => { n++; return new Promise((res) => { release = () => res(created()); }); } }).c);
    const first = slow.create("wsl", "a");
    expect(await slow.create("wsl", "b")).toBe(false);
    release(); await first;
    expect(n).toBe(1);
  });
  it("revoke gọi đúng id rồi nạp lại; thiếu cầu IPC thì client thật reject (giao diện hiện lỗi, không vỡ)", async () => {
    const { c, calls } = fakeClient();
    const s = createRemoteStore(c);
    await s.create("wsl", "A");
    expect(await s.revoke("n0")).toBe(true);
    expect(calls).toContain("revoke:n0");
    expect(s.get().envs[0]).toMatchObject({ revoked: true });
    await expect(remoteClient.status()).rejects.toThrow(/bridge missing/);
    const bad = createRemoteStore(remoteClient);
    await bad.refresh();
    expect(bad.get().load).toBe("error");
  });
  it("client thật gọi window.island.remote.invoke với đúng tên kênh (cầu giả)", async () => {
    const calls: unknown[][] = [];
    (globalThis as unknown as { window: unknown }).window = { island: { remote: { invoke: async (...a: unknown[]) => { calls.push(a); return a[0] === "list" ? [] : a[0] === "revoke" ? true : {}; } } } };
    try {
      await remoteClient.status(); await remoteClient.list(); await remoteClient.create({ kind: "wsl", label: "L" }); await remoteClient.revoke("e9");
      expect(calls).toEqual([["status"], ["list"], ["create", { kind: "wsl", label: "L" }], ["revoke", "e9"]]);
    } finally { delete (globalThis as unknown as { window?: unknown }).window; }
  });
  it("lastSeenKey", () => {
    expect(lastSeenKey(undefined, NOW)).toEqual({ key: "neverSeen" });
    expect(lastSeenKey(NOW - 10_000, NOW)).toEqual({ key: "seenJust" });
    expect(lastSeenKey(NOW - 5 * 60_000, NOW)).toEqual({ key: "seenMin", n: 5 });
    expect(lastSeenKey(NOW - 3 * 3_600_000, NOW)).toEqual({ key: "seenHour", n: 3 });
    expect(lastSeenKey(NOW - 50 * 3_600_000, NOW)).toEqual({ key: "seenDay", n: 2 });
    expect(lastSeenKey(NOW + 99_999, NOW)).toEqual({ key: "seenJust" });
  });
});

describe("i18n remote", () => {
  const t = makeTr("vi");
  it("vi và en có cùng bộ khóa, không rỗng, biến {x} giống nhau", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const k of Object.keys(dict.vi) as (keyof typeof dict.vi)[]) {
      expect(dict.vi[k].length, k).toBeGreaterThan(0);
      expect(dict.en[k].length, k).toBeGreaterThan(0);
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
      expect(vars(dict.en[k]), k).toBe(vars(dict.vi[k]));
    }
    for (const k of Object.keys(dict.vi)) expect(k.includes(".")).toBe(false);
  });
  it("hàm chuỗi phụ", () => {
    expect(t("seenMin", { n: 3 })).toBe("Thấy 3 phút trước");
    expect(createErrorText(t, "limit")).toContain(String(MAX_REMOTE_ENVS));
    expect(createErrorText(t, "xyz")).toBe(t("errGeneric"));
    expect(listenerText(t, { state: "unavailable", reason: "no-address" })).toContain("vEthernet");
    expect(listenerText(t, { state: "unavailable", reason: "error", error: "EADDRINUSE" })).toContain("EADDRINUSE");
  });
});

// ---- CSS
const ROOT = join(__dirname, "..", "..", "src", "renderer", "remote");
const css = readFileSync(join(ROOT, "remote.css"), "utf8");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx$/.test(n)) out.push(p); }
  return out;
}
describe("remote.css", () => {
  const tsx = walk(ROOT).map((f) => readFileSync(f, "utf8")).join("\n");
  it("mọi lớp rmt- dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const m of tsx.matchAll(/["'`]([^"'`\n]*\brmt-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(rmt-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    expect(used.size).toBeGreaterThan(15);
    const ids = new Set(["rmt-title", "rmt-secret-h", "rmt-ssh", "rmt-script", "rmt-token", "rmt-fw", "rmt-fw-created"]);
    const missing = [...used].filter((c) => !ids.has(c) && !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
  });
  it("selector cấp đầu luôn bắt đầu bằng .rmt- (không đụng lớp lõi), không hoạt ảnh lặp, không transition: all, có giảm chuyển động", () => {
    const body = stripCss(css);
    const tops = [...body.matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith(".") || x.startsWith("#"));
    expect(tops.length).toBeGreaterThan(20);
    expect(tops.filter((c) => !c.startsWith(".rmt-"))).toEqual([]);
    expect(body).not.toMatch(/animation[^;]*infinite|transition:\s*all/);
    expect(body).not.toMatch(/backdrop-filter|background-clip:\s*text/);
    expect(css).toContain("prefers-reduced-motion");
  });
  for (const scheme of ["dark", "light"] as const) {
    it(`tương phản chữ ≥ 4,5:1 (token --ai-*) trên nền thẻ, ô nhập và khung cảnh báo (${scheme}); nút chính trên màu nhấn`, () => {
      const col = (sel: string) => { const c = declOf(css, sel, "color"); if (!c) throw new Error(`không tìm thấy màu của ${sel}`); return c; };
      const bgOf = (sel: string) => declOf(css, sel, "background") ?? "var(--ai-bg)";
      const CARD = "var(--ai-surface-1)", INPUT = "var(--ai-bg)";
      const cases: [string, string][] = [
        [".rmt-hint", CARD], [".rmt-err", CARD], [".rmt-warn", CARD], [".rmt-env-seen", INPUT], [".rmt-tag", bgOf(".rmt-tag")],
        [".rmt-tag-off", bgOf(".rmt-tag-off")], [".rmt-b-danger", bgOf(".rmt-b")], [".rmt-b", bgOf(".rmt-b")], [".rmt-lab", CARD], [".rmt-env-name", INPUT],
        [".rmt-b-ok", bgOf(".rmt-b-ok")],
      ];
      for (const [sel, bg] of cases) expect(ratio(col(sel), bg, scheme), `${sel} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
      const warnBg = declOf(css, ".rmt-secret", "background")!;
      for (const fg of ["var(--ai-warning)", "var(--ai-fg)"]) expect(ratio(fg, warnBg, scheme), `${fg} trên khung bí mật`).toBeGreaterThanOrEqual(4.5);
      expect(ratio("var(--ai-fg-on-accent)", "var(--ai-accent-hover)", scheme)).toBeGreaterThanOrEqual(4.5);
      expect(ratio("var(--ai-focus)", CARD, scheme)).toBeGreaterThanOrEqual(3); // viền focus (thành phần giao diện ≥ 3:1)
    });
  }
  it("không còn màu viết cứng (#hex / rgb()) trong CSS của vùng; có nhánh giảm chuyển động của cài đặt", () => {
    expect(stripCss(css)).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(css).toMatch(/html\[data-motion="reduced"\]/);
  });
  it("có kiểu :focus-visible cho nút, ô nhập, khung bí mật", () => {
    expect(css).toMatch(/\.rmt-b:focus-visible/);
    expect(css).toMatch(/\.rmt-secret:focus-visible/);
  });
});
