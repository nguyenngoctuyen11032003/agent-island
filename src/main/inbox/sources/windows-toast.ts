import type { HealthReason, RawInboxItem, SourceHealth } from "../../../core/inbox-types";
import { logicalSourceOf, WEB_MARK } from "../../../core/inbox-normalize";
import { isBrowserSender } from "../../../core/web-sender";
import type { BackoffPolicy, CatchUpRequest, CatchUpResult, SelfTestResult, Source, SourceContext, StopReason } from "../source";

/**
 * Nguồn "Thông báo Windows": nghe tiến trình đọc UserNotificationListener của module notifications (điểm nghe notifTap),
 * không tự chạy PowerShell thứ hai. Không import electron để test được.
 * Kênh: windows-toast (độ tin "best-effort": chỉ thấy tin khi app nguồn đang chạy và thông báo của nó chưa bị tắt trong Windows).
 */
export interface ToastAdd {
  winId: number; app: string; aumid?: string; title: string; body: string; at: number; replay?: boolean;
  /** Host của trang web gửi (đã kiểm, core/web-sender.ts). */
  site?: string;
  /** AUMID mà tiến trình đọc báo, khi `aumid` được bổ sung sau từ cơ sở dữ liệu: id ngoài phải giữ nguyên. */
  idAumid?: string;
}

export interface ToastHooks {
  /** Gắn các hàm nghe; trả hàm gỡ. */
  attach(h: { add(a: ToastAdd): void; gone(ids: number[]): void; access(status: string): void; exit(code: number | null): void }): () => void;
  /** Bảo tiến trình đọc phát lại toàn bộ Action Center. false = không có tiến trình. */
  resync(): boolean;
  /** Trạng thái quyền hiện tại của tiến trình đọc (để nguồn biết ngay khi gắn, không phải đợi sự kiện đã phát trước đó). */
  accessNow?(): string;
  /** Hiện một toast thử (tiêu đề chứa marker). false = không hiện được. */
  showTestToast(marker: string): Promise<boolean>;
  platform: NodeJS.Platform;
}

const BACKOFF: BackoffPolicy = { baseMs: 2_000, capMs: 300_000, jitter: "full", resetAfterSuccess: true, honorRetryAfter: false };

export function toastToRaw(a: ToastAdd, deepLinkOk: boolean): RawInboxItem {
  const aumid = a.aumid ?? "";
  // App lạ (không có trong bảng AUMID): lấy tên hiển thị của app làm nguồn logic, thay vì chuỗi AUMID khó đọc.
  // Không có AUMID cũng giữ tên app: nếu không, mọi nơi gửi dồn hết vào một nguồn "Windows" (tắt một là tắt cả).
  const known = logicalSourceOf({ sourceId: "windows-toast", channel: "windows-toast", routeHint: aumid });
  const appName = a.app.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60);
  const logical = a.site || isBrowserSender(aumid, appName) ? "browser" : appName && (!aumid || known.startsWith("app:")) ? `app:${appName}` : undefined;
  return {
    ...(logical ? { logicalSource: logical } : {}),
    sourceId: "windows-toast",
    channel: "windows-toast",
    routeHint: a.site ? `${aumid}${WEB_MARK}${a.site}` : aumid,
    // winId một mình không đủ (Windows tái dùng số): thêm AUMID và giờ tạo.
    externalId: `${a.idAumid ?? aumid}|${a.winId}|${a.at}`,
    kind: "message",
    receivedAt: a.at,
    senderName: a.title || a.app,
    // Cùng tên người gửi ở hai trang là hai cuộc trò chuyện.
    conversationKey: `${aumid || a.app}|${a.site ? `${a.site}|` : ""}${a.title || a.app}`,
    conversationKind: "dm",
    conversationTitle: a.title || a.app,
    title: a.title || a.app,
    body: a.body,
    deepLink: deepLinkOk && aumid ? { kind: "aumid", aumid } : { kind: "none" },
  };
}

export function createWindowsToastSource(hooks: ToastHooks, validAumid: (s: unknown) => boolean = () => true): Source {
  let ctx: SourceContext | undefined;
  let detach: (() => void) | undefined;
  let status: SourceHealth["status"] = "starting";
  let reason: HealthReason | undefined;
  let detail: string | undefined;
  let lastEventAt: number | undefined, lastSuccessAt: number | undefined, lastErrorAt: number | undefined;
  let failures = 0;
  let latencyMs: number | undefined; // toast xuất hiện (giờ Windows) → nguồn nhận được; làm tròn, chỉ tin cậy khi >= 0
  const seen = new Map<number, string>(); // winId → externalId, để "toast đã gỡ" đánh dấu đã đọc
  let pendingTest: { marker: string; done: (ms: number) => void; t0: number } | undefined;

  const ok = () => { status = "ok"; reason = undefined; detail = undefined; failures = 0; lastSuccessAt = ctx?.now(); ctx?.touchSuccess(); };
  const fail = (s: SourceHealth["status"], r: HealthReason, d: string) => {
    status = s; reason = r; detail = d; failures++; lastErrorAt = ctx?.now();
    ctx?.reportHealth({ status: s, reason: r, detail: d });
  };

  const onAccess = (s: string) => {
    if (s === "Allowed") ok();
    else if (s === "off") fail("disabled", "bad-config", "Chưa bật chép thông báo Windows (Cài đặt › Thông báo › Chép thông báo Windows).");
    else if (s === "Denied") fail("needs-auth", "permission-revoked", "Windows chưa cho phép đọc thông báo (Cài đặt › Quyền riêng tư › Thông báo).");
    else if (s === "Unspecified") fail("needs-auth", "permission-revoked", "Chưa cấp quyền đọc thông báo Windows.");
    else if (s !== "starting" && s !== "unsupported") fail("failing", "helper-died", "Không đọc được trạng thái quyền thông báo.");
  };

  return {
    id: "windows-toast",
    type: "windows-toast",
    channel: "windows-toast",
    reliability: "best-effort",
    backoff: BACKOFF,
    requiredPermissions: ["windows-notifications"],

    async start(c) {
      if (detach) return; // lũy đẳng
      ctx = c;
      if (hooks.platform !== "win32") { fail("disabled", "unsupported-os", "Chỉ có trên Windows"); return; }
      detach = hooks.attach({
        add: (a) => {
          lastEventAt = c.now();
          if (!a.replay) { const d = c.now() - a.at; if (d >= 0 && d < 60_000) latencyMs = d; }
          const raw = toastToRaw(a, validAumid(a.aumid));
          if (pendingTest && a.title.includes(pendingTest.marker)) { const p = pendingTest; pendingTest = undefined; p.done(c.now() - p.t0); return; } // toast thử: không vào hộp thư
          if (raw.externalId) seen.set(a.winId, raw.externalId);
          if (seen.size > 2000) seen.delete(seen.keys().next().value as number);
          void c.emit(raw);
        },
        gone: (ids) => {
          const ext = ids.map((i) => seen.get(i)).filter((x): x is string => !!x);
          if (ext.length) void c.markReadAtSource(ext);
        },
        access: onAccess,
        exit: (code) => fail("failing", "helper-died", `Tiến trình đọc thông báo đã thoát (mã ${code ?? "?"}).`),
      });
      // Sự kiện quyền có thể đã phát trước khi nguồn gắn vào (module chạy lệch thứ tự): lấy trạng thái hiện tại.
      const now = hooks.accessNow?.();
      if (now) onAccess(now);
    },

    async stop(_why: StopReason) {
      detach?.(); detach = undefined;
      pendingTest = undefined;
      ctx = undefined; // không emit sau stop
    },

    health() {
      return { status, reason, detail, connectionMode: "Thông báo Windows", reliability: "best-effort", ...(latencyMs !== undefined ? { estLatencyMs: latencyMs } : {}), lastEventAt, lastSuccessAt, lastErrorAt, consecutiveFailures: failures };
    },

    async catchUp(_req: CatchUpRequest): Promise<CatchUpResult> {
      const sent = hooks.resync();
      return sent ? { fetched: 0, complete: true } : { fetched: 0, complete: false, error: "helper-died" };
    },

    async selfTest(): Promise<SelfTestResult> {
      if (!ctx) return { ok: false, reason: "unknown", detail: "Nguồn chưa chạy" };
      // Nguồn chưa chạy/tắt/chưa cấp quyền: không phải lỗi của nguồn nên đánh dấu notReady (dịch vụ không ghi lỗi sức khỏe).
      if (status !== "ok") return { ok: false, notReady: true, reason: reason ?? "unknown", detail: detail ?? "Nguồn chưa sẵn sàng" };
      const marker = `AI-TEST-${Math.random().toString(36).slice(2, 8)}`;
      const t0 = ctx.now();
      const got = new Promise<number | undefined>((res) => {
        const timer = setTimeout(() => { pendingTest = undefined; res(undefined); }, 3000);
        pendingTest = { marker, t0, done: (ms) => { clearTimeout(timer); res(ms); } };
      });
      const shown = await hooks.showTestToast(marker);
      if (!shown) { pendingTest = undefined; return { ok: false, reason: "unknown", detail: "Không hiện được toast thử" }; }
      const ms = await got;
      return ms === undefined ? { ok: false, reason: "app-notifications-off", detail: "Không nhận lại được toast thử trong 3 giây" } : { ok: true, latencyMs: ms };
    },
  };
}
