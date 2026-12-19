import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { net, shell } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { CHAT_CHANNELS, type ChatStreamPayload, type ProviderId } from "../../core/provider-types";
import { fragmentOf } from "../settings-fragments";
import assistantFragment from "../settings-fragments/assistant";
import { isProviderId } from "../providers/registry";
import { findBinary } from "../providers/binary";
import { realExec } from "../providers/cli-base";
import { CliSetup } from "../providers/cli-setup";
import { killTree } from "../providers/spawn";
import { chatController, MANAGED_CLI_DIR, registry, setStreamSink } from "../providers/runtime";

/**
 * Feature "providers" — thuộc Agent A (xem OWNERSHIP.md). Tiền tố IPC được cấp: chat:, providers:
 * Kênh chat:* CŨ (chat:list, chat:send, chat:stop…) nằm trong src/main/chat.ts (cũng thuộc A), không đăng ký lại ở đây.
 *
 *  chat:providers            → ProviderStatus[]   (kiểm tra cài đặt/đăng nhập, KHÔNG tốn token; cache 60 s)
 *  chat:models (provider?)   → ModelInfo[]        (mặc định + ~/.codex cache + model tự thêm trong Cài đặt)
 *  chat:regenerate (convId, opts?)                → chạy lại câu hỏi cuối
 *  chat:set-model (convId, model, provider)      → nhớ model cho hội thoại
 *  providers:refresh         → ProviderStatus[]   (bỏ cache, kiểm tra lại — nút "Kiểm tra lại" trong Cài đặt)
 *  chat:stream (main → island) ChatStreamPayload  (ChatController phát, gộp delta mỗi ~40 ms)
 *  providers:setup (id, opts?{device})  → {ok,message?}  cài CLI (nếu chưa có) rồi đăng nhập — cho máy không có CLI
 *  providers:install (id) · providers:login (id, opts?) · providers:logout (id) · providers:cancel (id)
 *  providers:code (id, code)   dán mã xác thực khi CLI hỏi · providers:open-url (id)  mở liên kết đăng nhập CLI đã in
 *  providers:state             → CliSetupEvent[]   (trạng thái mới nhất, để cửa sổ Cài đặt mở lại giữa chừng)
 *  providers:setup (main → mọi cửa sổ) CliSetupEvent: sự kiện tiến trình cài/đăng nhập (cùng tên kênh với lệnh; phân biệt invoke / send)
 *
 * AGENT_ISLAND_MOCK_CHAT=1: provider giả (runtime.initProviders) + chat:mock-run / chat:mock-stop cho người làm giao diện.
 * register() đồng bộ: mọi việc chậm (dò CLI) chỉ chạy khi renderer gọi.
 */
export function register(ctx: FeatureContext): void {
  setStreamSink((p) => ctx.send(CHAT_CHANNELS.stream, p));

  ctx.handle(CHAT_CHANNELS.providers, () => registry().statuses());
  ctx.handle("providers:refresh", () => { registry().refresh(); return registry().statuses(); });
  ctx.handle(CHAT_CHANNELS.models, (_e, id) => registry().models(isProviderId(id) ? id : undefined));
  ctx.handle(CHAT_CHANNELS.regenerate, (_e, convId, opts) => {
    const c = chatController();
    if (!c) return { ok: false, message: "Khung Chat chưa sẵn sàng." };
    return c.regenerate(typeof convId === "string" ? convId.slice(0, 200) : "", opts);
  });
  ctx.handle(CHAT_CHANNELS.setModel, (_e, convId, model, provider) => {
    const c = chatController();
    if (!c) return { ok: false, message: "Khung Chat chưa sẵn sàng." };
    return c.setModel(typeof convId === "string" ? convId.slice(0, 200) : "", model, provider);
  });

  // Đổi đường dẫn CLI trong Cài đặt → dò lại ngay (không đợi hết cache 60 s).
  ctx.onSettings((next, prev) => {
    const a = fragmentOf(next, assistantFragment), b = fragmentOf(prev, assistantFragment);
    if (a.claudePath !== b.claudePath || a.codexPath !== b.codexPath) { try { registry().refresh(); } catch { /* chưa khởi tạo */ } }
  });

  registerSetup(ctx);

  if (process.env.AGENT_ISLAND_MOCK_CHAT === "1") registerMock(ctx);
}

const pid = (v: unknown) => (isProviderId(v) ? v : null);

/** Cài CLI + đăng nhập trong ứng dụng. Chỉ nhận id nhà cung cấp từ renderer: đường dẫn, URL, lệnh đều do main tự dựng. */
function registerSetup(ctx: FeatureContext) {
  const customPath = (id: ProviderId) => { const a = fragmentOf(ctx.settings(), assistantFragment); return id === "claude" ? a.claudePath : a.codexPath; };
  const setup = new CliSetup({
    root: MANAGED_CLI_DIR,
    platform: process.platform,
    arch: process.arch,
    // net.fetch dùng cấu hình proxy/chứng chỉ của Windows (mạng công ty), Node fetch thì không.
    fetch: (url, init) => net.fetch(url, { signal: init?.signal }),
    locate: (id) => findBinary(id, customPath(id)),
    extract: (archive, dest, signal) => new Promise<void>((res, rej) => {
      const tar = join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"); // bsdtar có sẵn từ Windows 10; tar của Git hiểu "C:" là máy từ xa
      const c = execFile(tar, ["-xzf", archive, "-C", dest, "--strip-components=1"], { windowsHide: true, timeout: 15 * 60_000, signal }, (e) => (e ? rej(new Error(`Giải nén không được: ${e.message.slice(0, 160)}`)) : res()));
      c.on("error", rej);
    }),
    run: realExec,
    spawn,
    killTree,
    openExternal: (u) => void shell.openExternal(u),
    emit: (ev) => ctx.broadcast("providers:setup", ev),
    refresh: () => { try { registry().refresh(); } catch { /* chưa khởi tạo */ } },
    detect: (id) => registry().get(id).detect(),
    log: ctx.log,
  });
  const optsOf = (o: unknown) => ({ device: !!(o && typeof o === "object" && (o as { device?: unknown }).device === true) });
  ctx.handle("providers:setup", (_e, id, o) => { const p = pid(id); return p ? setup.setup(p, optsOf(o)) : { ok: false, message: "id" }; });
  ctx.handle("providers:install", (_e, id) => { const p = pid(id); return p ? setup.install(p) : { ok: false, message: "id" }; });
  ctx.handle("providers:login", (_e, id, o) => { const p = pid(id); return p ? setup.login(p, optsOf(o)) : { ok: false, message: "id" }; });
  ctx.handle("providers:logout", (_e, id) => { const p = pid(id); return p ? setup.logout(p) : { ok: false, message: "id" }; });
  ctx.handle("providers:cancel", (_e, id) => { const p = pid(id); return !!p && setup.cancel(p); });
  ctx.handle("providers:code", (_e, id, code) => { const p = pid(id); return !!p && typeof code === "string" && setup.submitCode(p, code); });
  ctx.handle("providers:open-url", (_e, id) => { const p = pid(id); return !!p && setup.openLoginUrl(p); });
  ctx.handle("providers:state", () => setup.snapshot());
}

/** Chạy thử luồng stream mà không cần hội thoại (chỉ khi AGENT_ISLAND_MOCK_CHAT=1). */
function registerMock(ctx: FeatureContext) {
  let running: AbortController | null = null;
  ctx.handle("chat:mock-run", async (_e, text, model, provider) => {
    const id: ProviderId = isProviderId(provider) ? provider : "claude";
    running?.abort();
    const ctl = new AbortController();
    running = ctl;
    const base = { convId: "mock", msgId: `mock-${Date.now()}`, model: typeof model === "string" ? model.slice(0, 100) : "mock-fast", provider: id };
    for await (const ev of registry().get(id).run({ convId: base.convId, messages: [{ role: "user", content: typeof text === "string" ? text.slice(0, 8000) : "" }], model: base.model, signal: ctl.signal })) {
      ctx.send(CHAT_CHANNELS.stream, { ...ev, ...base } satisfies ChatStreamPayload);
    }
    if (running === ctl) running = null;
    return true;
  });
  ctx.handle("chat:mock-stop", () => { running?.abort(); return true; });
}
