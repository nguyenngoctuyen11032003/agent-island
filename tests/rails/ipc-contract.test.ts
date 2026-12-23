import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript-api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Hợp đồng IPC đầu-cuối: mọi kênh renderer GỌI phải có handler thật ở main (và preload cho qua), mọi sự kiện renderer NGHE phải có nơi gửi.
// Phía main: chạy đúng các hàm đăng ký thật trên một ipcMain giả (bắt được cả kênh dựng từ hằng số/vòng lặp).
// Phía renderer: đọc cây cú pháp, kể cả client Proxy (inbox.mark → inbox:mark) và hàm bọc (call("start") trong focus/api.ts → focus:start).

const h = vi.hoisted(() => {
  const handlers = new Set<string>();
  const listeners = new Set<string>();
  const any: any = new Proxy(function () {}, {
    get: (_t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? function* () {} : k === "getPath" || k === "getAppPath" || k === "getVersion" ? () => "0.0.0" : any),
    apply: () => any, construct: () => any,
  });
  return { handlers, listeners, any };
});
vi.mock("electron", () => {
  const ipcMain = {
    handle: (c: string) => { if (h.handlers.has(c)) throw new Error(`trùng kênh ${c}`); h.handlers.add(c); },
    on: (c: string) => { h.listeners.add(c); },
    removeHandler: (c: string) => { h.handlers.delete(c); },
  };
  const names = ["app", "BrowserWindow", "Notification", "powerMonitor", "screen", "session", "Tray", "Menu", "nativeImage", "shell", "clipboard", "dialog", "globalShortcut", "net", "safeStorage", "systemPreferences", "nativeTheme", "webContents", "desktopCapturer", "powerSaveBlocker"];
  return { ...Object.fromEntries(names.map((n) => [n, h.any])), ipcMain, default: {} };
});

function walk(d: string, out: string[] = []): string[] {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(n) && !n.endsWith(".d.ts")) out.push(p.replace(/\\/g, "/"));
  }
  return out;
}
const parse = (f: string) => ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const PRELOAD = readFileSync("src/main/preload.ts", "utf8");
const list = (re: RegExp) => new Set([...(re.exec(PRELOAD)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]!));
const NS = list(/const NAMESPACES = \[([^\]]*)\]/);
const RAW = list(/RAW_INVOKE[^=]*=\s*new Set\(\[([^\]]*)\]/);

/** Giá trị chuỗi có thể có của một biểu thức: "a", cond ? "a" : "b". */
function strings(e: ts.Expression | undefined): string[] {
  if (!e) return [];
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isConditionalExpression(e)) return [...strings(e.whenTrue), ...strings(e.whenFalse)];
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return strings(e.expression);
  return [];
}

type Use = { ch: string; at: string };
/** Client Proxy xuất ra từ file khác: tên biến → namespace. */
const PROXY_EXPORTS: Record<string, string> = { inbox: "inbox", inboxOtp: "inbox", profile: "profile", mediaM5: "media" };
const RAW_CH = /^[a-z][a-z0-9-]*:[a-zA-Z0-9][a-zA-Z0-9:-]*$/;
/** File gọi kênh qua transport truyền vào, không ghi namespace theo mẫu nhận ra được. */
const FILE_NS: Record<string, string> = { "src/renderer/onboarding/onbApi.ts": "onb" };
const EVENT_FNS = new Set(["on", "onEvent", "onEnt"]);

/**
 * Hàm bọc trong một file: hàm nhận tên kênh ở tham số thứ i rồi chuyển tiếp cho `invoke` hoặc cho một hàm bọc khác
 * (`const call = (name, …) => b.invoke(name, …)`, `ok("completeTask", …)`). Tính tới điểm dừng để bắt cả bọc nhiều lớp.
 */
function wrappersOf(sf: ts.SourceFile): Map<string, number> {
  const out = new Map<string, number>([["invoke", 0]]);
  const fns: Array<{ name: string; params: string[]; body: ts.Node }> = [];
  const collect = (n: ts.Node): void => {
    const fn = ts.isFunctionDeclaration(n) ? n : (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) ? n.initializer : undefined;
    const name = ts.isFunctionDeclaration(n) ? n.name?.text : ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n) ? n.name.getText() : undefined;
    if (fn?.body && name) fns.push({ name, params: fn.parameters.map((p) => p.name.getText()), body: fn.body });
    // `const call: Invoke = invoke ?? ((name, ...a) => …)`: gọi thẳng bằng tên kênh.
    if (ts.isVariableDeclaration(n) && n.type?.getText() === "Invoke") out.set(n.name.getText(), 0);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  for (let changed = true; changed;) {
    changed = false;
    for (const f of fns) {
      if (out.has(f.name)) continue;
      const visit = (n: ts.Node): void => {
        if (ts.isCallExpression(n)) {
          const i = out.get(lastName(n));
          const arg = i === undefined ? undefined : n.arguments[i];
          const k = arg && ts.isIdentifier(arg) ? f.params.indexOf(arg.text) : -1;
          if (k >= 0 && !out.has(f.name)) { out.set(f.name, k); changed = true; }
        }
        ts.forEachChild(n, visit);
      };
      visit(f.body);
    }
  }
  return out;
}
const calleeText = (n: ts.CallExpression) => n.expression.getText().replace(/[!?]/g, "").replace(/\s+/g, "");
const lastName = (n: ts.CallExpression) => calleeText(n).split(".").pop()!;

function scanRenderer(): { ns: Use[]; raw: Use[]; events: Use[]; unresolved: string[] } {
  const ns: Use[] = [], raw: Use[] = [], events: Use[] = [], unresolved: string[] = [];
  for (const f of walk("src/renderer")) {
    const sf = parse(f);
    const text = sf.text;
    // Namespace mà file này nói tới: `island?: { focus?: …`, `island?.focus`, `island.focus.on`, `bridge()?.calendar`, `bridge("priv")`.
    const own = new Set([...text.matchAll(/(?:island\??(?:\.|: \{ )|(?:bridge|get)\(\)\??\.|bridge\("|w\?\.|as unknown as \{ )([a-z]+)\b/g)].map((m) => m[1]!).filter((n) => NS.has(n)));
    if (FILE_NS[f]) { own.clear(); own.add(FILE_NS[f]!); }
    const proxies = new Map<string, string>();
    const factories = new Map<string, string>();
    const wrappers = wrappersOf(sf);
    const at = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const apiNs = (e: ts.Node | undefined) => (e && ts.isCallExpression(e) && e.expression.getText() === "api" ? strings(e.arguments[0]).find((s) => NS.has(s)) : undefined);
    const visitDecl = (n: ts.Node): void => {
      if (ts.isImportSpecifier(n) && PROXY_EXPORTS[(n.propertyName ?? n.name).text] && /client"/.test(n.parent.parent.parent.getText())) proxies.set(n.name.text, PROXY_EXPORTS[(n.propertyName ?? n.name).text]!);
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const direct = apiNs(n.initializer);
        if (direct) proxies.set(n.name.text, direct);
        const made = ts.isArrowFunction(n.initializer) ? apiNs(n.initializer.body) : undefined;
        if (made) factories.set(n.name.text, made);
      }
      ts.forEachChild(n, visitDecl);
    };
    visitDecl(sf);
    const visit = (n: ts.Node): void => {
      if (ts.isPropertyAccessExpression(n)) {
        // biến Proxy: inbox.mark(…); api("media").lyrics(…); const providers = () => api("providers") → providers().setup(…)
        const e = n.expression;
        const owner = ts.isIdentifier(e) ? proxies.get(e.text) : apiNs(e) ?? (ts.isCallExpression(e) && ts.isIdentifier(e.expression) ? factories.get(e.expression.text) : undefined);
        if (owner) ns.push({ ch: `${owner}:${n.name.text}`, at: at(n) });
      }
      if (ts.isCallExpression(n)) {
        const last = lastName(n);
        const direct = /island\.([a-z]+)\.(invoke|on)$/.exec(calleeText(n));
        const s0 = strings(n.arguments[0]), s1 = strings(n.arguments[1]);
        const idx = wrappers.get(last);
        const name = idx === undefined ? [] : strings(n.arguments[idx]);
        if (direct && NS.has(direct[1]!)) for (const s of s0) (direct[2] === "on" ? events : ns).push({ ch: `${direct[1]}:${s}`, at: at(n) });
        else if (s1.length && s0.length && s0.every((s) => NS.has(s)) && (EVENT_FNS.has(last) || last === "call")) for (const a of s0) for (const b of s1) (last === "call" ? ns : events).push({ ch: `${a}:${b}`, at: at(n) });
        else if (name.length) {
          for (const s of name) {
            if (RAW_CH.test(s)) raw.push({ ch: s, at: at(n) });
            else if (own.size === 1) ns.push({ ch: `${[...own][0]}:${s}`, at: at(n) });
            else unresolved.push(`${s} (${at(n)}: ${[...own].join("|") || "?"})`);
          }
        } else if (own.size === 1 && last === "on") for (const s of s0) events.push({ ch: `${[...own][0]}:${s}`, at: at(n) });
        // `either("remove", "shelf:remove", id)`: kênh thô dự phòng đứng ở tham số khác.
        if (idx !== undefined) for (const a of n.arguments) for (const s of strings(a)) if (!name.includes(s) && RAW_CH.test(s)) raw.push({ ch: s, at: at(n) });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { ns, raw, events, unresolved };
}

describe("hợp đồng IPC renderer ↔ main", () => {
  const uses = scanRenderer();
  const home = mkdtempSync(join(tmpdir(), "ai-ipc-"));
  const status: Record<string, { ok: boolean; error?: string }> = {};

  beforeAll(async () => {
    process.env.AGENT_ISLAND_HOME = home;
    process.env.CLAUDE_CONFIG_DIR = join(home, "claude");
    process.env.CODEX_HOME = join(home, "codex");
    const { ipcMain } = await import("electron");
    const { ctx, mods } = await import("../../src/main/app/context");
    (await import("../../src/main/app/modules")).initModules();
    (await import("../../src/main/app/ipc-core")).registerCoreIpc();
    (await import("../../src/main/app/ipc-assistant")).registerAssistantIpc();
    (await import("../../src/main/app/ipc-settings")).registerSettingsIpc();
    (await import("../../src/main/app/ipc-shelf")).registerShelfIpc();
    (await import("../../src/main/app/ipc-launcher")).registerLauncherIpc();
    (await import("../../src/main/app/tools-wire")).wireTools();
    const { registerFeatures } = await import("../../src/main/ipc-registry");
    const { FEATURES } = await import("../../src/main/features");
    Object.assign(status, await registerFeatures(FEATURES, { ipc: ipcMain as never, settings: () => ctx.settings, host: mods.host, log: () => {}, onSettings: () => () => {}, sendIsland: () => {}, broadcast: () => {} }));
  }, 60_000);
  afterAll(() => { try { rmSync(home, { recursive: true, force: true }); } catch { /* tệp còn mở: thư mục tạm, hệ điều hành dọn */ } });

  const report = (u: Use[], ok: (ch: string) => boolean) => [...new Set(u.filter((x) => !ok(x.ch)).map((x) => `${x.ch} (${x.at})`))];

  it("mọi feature đăng ký được trên Electron giả (không thì kênh của nó không được kiểm)", () => {
    expect(Object.entries(status).filter(([, s]) => !s.ok).map(([id, s]) => `${id}: ${s.error}`)).toEqual([]);
    expect(h.handlers.size).toBeGreaterThan(300);
  });

  it("bộ quét renderer còn hiệu lực: thấy đủ nhiều lời gọi, gồm cả client Proxy và hàm bọc", () => {
    const seen = new Set([...uses.ns, ...uses.raw].map((x) => x.ch));
    for (const ch of ["inbox:mark", "profile:setOverride", "focus:start", "calendar:state", "controls:cmd", "media:select", "rmd:snooze", "update:check", "clip:copy", "perm:decide", "session:focus", "onb:tryMusic"]) expect(seen, ch).toContain(ch);
    expect(seen.size).toBeGreaterThan(200);
    expect(uses.unresolved, "lời gọi không rõ namespace: thêm vào FILE_NS").toEqual([]);
  });

  it("mọi kênh theo namespace mà renderer gọi đều có handler", () => {
    expect(report(uses.ns, (c) => h.handlers.has(c))).toEqual([]);
  });

  it("mọi kênh thô mà renderer gọi đều có handler VÀ được preload cho qua", () => {
    expect(report(uses.raw, (c) => h.handlers.has(c))).toEqual([]);
    expect(report(uses.raw, (c) => RAW.has(c))).toEqual([]);
  });

  it("danh sách kênh thô của preload không chứa kênh chết", () => {
    expect([...RAW].filter((c) => !h.handlers.has(c))).toEqual([]);
  });

  it("mọi sự kiện namespace renderer nghe đều có nơi gửi ở main", () => {
    const sent = new Set<string>();
    for (const f of [...walk("src/main"), ...walk("src/core")]) {
      const visit = (n: ts.Node): void => {
        if (ts.isStringLiteralLike(n) && RAW_CH.test(n.text) && !(ts.isCallExpression(n.parent) && /(^|\.)(handle|h)$/.test(n.parent.expression.getText()))) sent.add(n.text);
        ts.forEachChild(n, visit);
      };
      visit(parse(f));
    }
    expect(uses.events.length).toBeGreaterThan(20);
    expect(report(uses.events, (c) => sent.has(c))).toEqual([]);
  });
});
