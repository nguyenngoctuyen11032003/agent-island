# M6-session: trải nghiệm phiên (10.5)

Vùng: `src/core/session-insight.ts`, `src/core/usage.ts`/`codex-usage.ts` (kiểm lại, không phải sửa), `src/main/agentx/**`, `src/platform/**`, `src/renderer/agents/**`,
`src/renderer/{AgentsTab,Timeline,UsageRings}.tsx`, `src/renderer/i18n/agentx.ts`, `src/renderer/styles/agentx.css`, `tests/agentx/**`, `tests/usage.test.ts`.

## Đã làm

1. **`core/session-insight.ts` (thuần)**
   - `turnSummary(prev, next, ev, opts?)`: kết quả `error` (StopFailure, `ev.ok === false`, hoặc công cụ cuối của lượt báo lỗi) > `needs-you` (phiên đang chờ lúc dừng / còn yêu cầu quyền) > `success` (công cụ cuối ok, hoặc hook đưa kèm câu trả lời cuối) > `unknown`. `filesChanged` và `toolCalls` đếm từ dòng thời gian CỦA LƯỢT (file khác nhau); dòng thời gian bị cắt đầu (≥ 200 mục) thì bỏ hai trường này (chỉ là cận dưới). `durationMs` = `turnStartedAt` → `doneAt`. `line` = `ev.message` đã che bí mật, ≤ 120 ký tự. Thiếu dữ liệu thì không có trường đó.
   - `detectInsights(session, { now, contextPct?, contextAt?, usage, settings })` với khóa ổn định: `context-high:<sid>`; `usage-high:<agent>:<phút>` / `usage-fast:<agent>:<phút>` (khóa theo TÀI KHOẢN, không theo phiên; `detail` = `"<agent>:<phút>"` để giao diện tra giờ reset trong `snap.usage`); `repeat-fail:<sid>:<ts lần lỗi đầu>` (không đổi khi chuỗi dài thêm); `long-run:<sid>:<turnStartedAt>`.
   - Chống báo nhầm: số liệu hạn mức cũ > 30 phút hoặc cửa sổ đã qua reset bị bỏ; `usage-fast` cần ≥ 10% đã dùng, `fullIn` ≤ 30 phút và chưa tới 80%; lặp lỗi chỉ tính chuỗi lỗi CUỐI CÙNG cùng nhãn, bị ngắt bởi thành công/prompt/kết quả không rõ, lệnh đang chạy bị bỏ qua; chạy lâu chỉ khi `running|stale` và KHÔNG có sự kiện mới; công cụ đang mở (build dài) chỉ bị báo khi mở quá `max(3×ngưỡng, 60 phút)` VÀ không có sự kiện mới, kèm tên công cụ; chờ duyệt/xong/rảnh không bao giờ là "chạy mãi"; đồng hồ lùi không báo.
2. **`main/agentx/service.ts`**: `createAgentxService(deps)` → `tick() / onTurnStop() / insights() / summaries() / dismiss() / pin() / rename() / hideOld() / setView()`. Không có bộ hẹn giờ. Bỏ qua = giữ theo khóa tới khi điều kiện hết liên tục ≥ 60 s (chống nhấp nháy quanh ngưỡng). Tóm tắt: mỗi phiên một cái, trần 50, không hiện khi lượt mới đã bắt đầu. Ghim ≤ 100, tên ≤ 200 (mỗi tên ≤ 60 ký tự, bỏ ký tự điều khiển/đổi chiều), dọn ghim/tên của phiên vắng khỏi lịch sử ≥ 10 phút.
3. **Chuyển đúng cửa sổ**: `platform/window-pick.ts` (thuần: `pickWindow`, `parseWindowDump`) + `windows.ts` (mỏng: PowerShell liệt kê cửa sổ + chuỗi tiến trình cha, rồi `raise`). Khớp theo: IDE theo tên dự án trong tiêu đề, chuỗi PID cha (cửa sổ tổ tiên gần nhất; nhiều cửa sổ cùng tiến trình → ưu tiên tiêu đề chứa tên dự án/tên phiên → cửa sổ trên cùng), dự phòng theo tiêu đề chỉ trong terminal/IDE đã biết. Cửa sổ thu nhỏ được khôi phục. Không bao giờ đưa cửa sổ Explorer/hệ thống lên thay terminal đã đóng. Phiên từ xa (`envLabel`) KHÔNG dùng PID. Kết quả `FocusResult.reason`: `closed | not-found | remote | blocked | unsupported | error` (thất bại) và `ambiguous` (ok:true, có nhiều cửa sổ giống nhau).
4. **`core/usage` & `codex-usage`**: đối chiếu tài liệu chính thức và dữ liệu thật; không phải đổi mã (xem "Kiểm chứng"). Thêm test khóa hành vi.
5. **Giao diện** `src/renderer/agents/**`: `useAgentx`, `InsightBanner`, `TurnSummaryLine`, `SessionList` (nhóm theo dự án, ghim, đổi tên F2/nút, chip agent + chip môi trường, lọc "Cần tôi", ẩn phiên cũ); `AgentsTab` dùng chúng; `Timeline` hiện tóm tắt + cảnh báo của phiên; `UsageRings` thêm nhãn aria, nguồn dữ liệu và giờ cập nhật/giờ reset.

## Kiểm chứng

| Việc | Kết quả | Bằng chứng |
|---|---|---|
| Test `tests/agentx/**` + `tests/usage.test.ts` | ✅ 183 test pass | `npx vitest run tests/agentx tests/usage.test.ts` |
| Toàn bộ test | ✅ 3552 pass, 10 skip (có sẵn) | `npx vitest run` (219 file) |
| `npm run typecheck` | ✅ | main + renderer |
| Chọn cửa sổ trên danh sách giả nhiều màn hình, nhiều cửa sổ cùng dự án, từ xa | ✅ | `tests/agentx/window-pick.test.ts` |
| Focus thật (Win32/PowerShell): theo chuỗi PID, khôi phục cửa sổ THU NHỎ, cửa sổ đã đóng → `closed` | ✅ | Tự dựng một cửa sổ WinForms tiêu đề `AIFOCUSTEST-Tmp-Window` (tiến trình riêng, đã tắt sau thử): `list` thấy `minimized:true` → `raise` trả `ok` → `minimized:false, z:0`; tắt tiến trình → `alive:false`, 0 cửa sổ, `pickWindow` trả `closed`. `raise` một hwnd không tồn tại → `gone`. Không đụng cửa sổ của người dùng (lần thử đầu bằng Notepad lỡ trúng cửa sổ Notepad có sẵn của người dùng, chỉ đưa lên trước, không đổi gì; sau đó chỉ dùng cửa sổ tự dựng). |
| Nhiều màn hình thật | ⚠️ | Máy dev chỉ có 1 màn hình. `EnumWindows` liệt kê mọi màn hình và logic chọn không phụ thuộc màn hình (test dùng `monitor` khác nhau); chưa thấy thật khi cửa sổ nằm màn hình thứ hai. |
| Cửa sổ Windows Terminal nhiều tab/nhiều cửa sổ cùng một tiến trình | ⚠️ | Chỉ có test giả; chưa thử Windows Terminal thật với nhiều cửa sổ cùng dự án. |
| Phiên WSL/SSH thật | ⚠️ | Chỉ test giả (`remote`); chưa có Claude Code chạy trong WSL để thử. |
| `core/usage` đúng với tài liệu status line | ✅ | Đọc https://code.claude.com/docs/en/statusline ngày 2026-12-17. `claude --version` = 2.1.348. `rate_limits.five_hour / seven_day / spend_limit` (`used_percentage`, `resets_at` giây epoch; `used_usd`, `limit_usd`, `period` daily/weekly/monthly có thể vắng), `context_window.used_percentage` (có thể `null` đầu phiên) KHÔNG đổi tên so với mã `claudeUsage`/`contextOf`. Không có trường mới cần đọc; test khóa bằng chính JSON mẫu của tài liệu. |
| Đổi ngữ nghĩa cần biết | ✅ ghi nhận | Từ Claude Code v2.1.336, `used_percentage` là % của CỬA SỔ TỰ NÉN (auto-compact), không phải cửa sổ đầy đủ; ngưỡng 80% vì vậy nghĩa là "gần lúc tự nén". Lời cảnh báo ghi "Cửa sổ ngữ cảnh đã đầy N%" theo đúng số status line báo. |
| `codex-usage.ts` đúng với Codex thật | ✅ | Bản ghi `token_count` thật của codex-cli 0.166.0 trên máy (đọc chỉ các con số): `rate_limits.primary/secondary {used_percent, window_minutes, resets_at}`, `info.last_token_usage.total_tokens`, `info.model_context_window` đúng như mã đọc; khớp `NOTES/codex-monitor-spec.md`. Trường mới (`credits`, `plan_type`, `rate_limit_reached_type`…) không dùng nên vô hại. Test dùng chính cấu trúc đó. |
| Hook không đưa `ok` cho `Stop`/`StopFailure` | ⚠️ | `turnSummary` nhận `ev.ok === false`; hiện chỉ nhận ra StopFailure qua tiền tố `"Lỗi:"` (xem yêu cầu 9). |
| Giao diện trong app thật | ⚠️ | Chỉ có test dựng HTML (`react-dom/server`) và gọi thẳng hàm xử lý; chưa mở app Electron để xem bằng mắt (cần người tích hợp nối xong). |

## API cho người tích hợp

```ts
// src/main/agentx/service.ts
createAgentxService({
  settings: () => AgentsSettings,              // fragment `agents` đã chuẩn hóa
  sessions: () => Session[],                    // store.all() (kể cả đã kết thúc, còn trong lịch sử)
  contextOf: (id) => number | { pct: number; at: number } | undefined,
  usage: () => UsageInfo[],                     // usageTracker.list() (+ Codex nếu có)
  notify: (n: AgentxNotice) => void,            // { type: "insight", insight } | { type: "summary", summary }
  setSettings: (p: { sessions: AgentsSettings["sessions"] }) => void,
  now: () => number,
  pendingPermissions?: (sessionId) => number,   // broker.list().filter(...).length
}): {
  tick(): SessionInsight[]                      // gọi từ vòng tick sẵn có (KHÔNG có timer riêng)
  onTurnStop(next: Session, ev: AgentEvent, prev?: Session): TurnSummary | null
  insights(): SessionInsight[]                  // đã trừ cảnh báo bị bỏ qua
  summaries(): TurnSummary[]
  dismiss(id): boolean; pin(sid, on): boolean; rename(sid, name): boolean; hideOld(hours): boolean
  setView({ groupByProject?, onlyNeedsMe? }): boolean
}
// src/renderer/agents: useAgentx(), InsightBannerView/InsightBanner, TurnSummaryLineView/TurnSummaryLine, SessionToolbarView, AgentRow, SessionGroups,
//   buildList/readPrefs (session-model), focusMessage, agentxApi/onAgentx (client). Export từ src/renderer/agents/index.ts.
// AgentsTab giữ nguyên chữ ký; AgentsTabView({ snap, now, setToast, detailId, setDetailId, agentx?: { insights, summaries }, actions? }) là bản thuần để test.
```

Dữ liệu IPC mà giao diện mong đợi:
- `agentx:insights` → `{ insights: SessionInsight[]; summaries: TurnSummary[] }` (một mảng `SessionInsight[]` trần cũng được). Sự kiện đẩy `agentx:changed` mang đúng payload đó (giao diện cũng tự thăm dò mỗi 30 s nên không bắt buộc).
- `pin(sessionId, on)`, `rename(sessionId, name)`, `hideOld(hours)`, `dismissInsight(id)`, `setView(patch)` → `true` khi thành công (hoặc `{ ok: true }`), `false` khi bị từ chối.
- Tên/ghim/ẩn phiên cũ giao diện đọc từ `snap.settings.features.agents.sessions`, nên chỉ cần `setSettings` ghi đúng vào đó và snapshot được đẩy lại.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Module `src/main/modules/agentx.ts`** dựng dịch vụ và gọi `tick()` từ vòng tick sẵn có:
   ```ts
   const agentx = createAgentxService({
     settings: () => fragmentOf(ctx.settings, agentsFragment),
     sessions: () => store.all(),
     contextOf: (id) => { const pct = contextBySession.get(id); const at = contextAtBySession.get(id); return pct === undefined ? undefined : at ? { pct, at } : pct; },
     usage: () => usageTracker.list(),
     notify: (n) => { pushState(); broadcast("agentx:changed", { insights: agentx.insights(), summaries: agentx.summaries() }); /* tùy chọn: thông báo hệ thống cho n.type === "insight" */ },
     setSettings: (p) => void applySettings({ ...ctx.settings, features: mergeFeatures(ctx.settings.features, { agents: p }) }),
     now: Date.now,
     pendingPermissions: (sid) => broker.list().filter((x) => x.sessionId === sid).length,
   });
   ```
   `mergeFeatures` phải thay cả đối tượng `sessions` (nếu hợp nhất sâu, mảng `pinned` và bản đồ `aliases` sẽ không xóa được phần tử).
2. **Ghi thời điểm status line** để cảnh báo nói đúng độ trễ: ở chỗ đang gán `contextBySession.set(id, pct)` (`src/main/index.ts`), thêm `contextAtBySession.set(id, Date.now())` (Map mới trong `app/context.ts`). Thiếu thì cảnh báo dùng lúc phát hiện, độ trễ không chính xác.
3. **`applyEnvelope` (src/main/app/snapshot.ts)**: gọi `onTurnStop` với phiên TRƯỚC và SAU khi áp dụng sự kiện:
   ```ts
   if (ev) {
     const prev = store.get(ev.sessionId);
     store.apply(ev);
     if (ev.type === "turn_stop") { const next = store.get(ev.sessionId); if (next) agentx.onTurnStop(next, ev, prev); }
   }
   ```
4. **IPC `features/agentx.ts`** (kiểm kiểu từng tham số: `sessionId`/`id` chuỗi 1–200 ký tự, `on` boolean, `hours` số hữu hạn ≥ 0, `name` chuỗi ≤ 200): `insights` → `{ insights: agentx.insights(), summaries: agentx.summaries() }`; `pin` → `agentx.pin`; `rename` → `agentx.rename`; `hideOld` → `agentx.hideOld`; `dismissInsight` → `agentx.dismiss`; **thêm kênh `setView`** (`agentx.setView`) vào `AGENTX_CHANNELS` trong `core/agent-types.ts` (hợp đồng hiện thiếu; giao diện gọi nó để lưu "nhóm theo dự án"/"chỉ cần tôi", không có kênh thì giữ ở bộ nhớ tab và vẫn chạy).
5. **preload**: `window.island.agentx = { invoke, on }` theo mẫu các namespace khác (giao diện dùng `window.island.agentx` trực tiếp, không cần thêm `"agentx"` vào `IslandNsName`).
6. **`session:focus` (src/main/app/ipc-core.ts)**: truyền thêm tên phiên và nhãn môi trường, nếu không phiên WSL/SSH sẽ bị dò bằng PID của máy khác (bị bỏ qua) và không biết là phiên từ xa:
   ```ts
   return focusWindow({ pid: s.pid, cwd: s.cwd, projectName: s.projectName, vscode: s.source === "vscode", title: s.title, envLabel: s.envLabel });
   ```
   Giao diện đã dịch `reason` sang vi/en; `message` tiếng Việt vẫn có làm dự phòng.
7. **`AgentsTab.tsx`**: phần thẻ quyền nằm giữa hai dấu `{/* M6-QUEUE … */}` và `{/* M6-QUEUE-END */}`; thay nguyên khối `snap.permissions.map(...)` đó bằng `PermQueue` của agent queue. Phần còn lại không phụ thuộc nó.
8. **Namespace i18n (tuỳ chọn)**: `i18n/agentx.ts` đã sẵn sàng; giao diện của vùng này tra thẳng từ dict nên không bắt buộc đăng ký vào `NAMESPACES`. Nếu đăng ký (`agentx`), test `cross-check` "không chuỗi nào chờ người tích hợp" vẫn qua.
9. **Gửi cho agent adapters** (`src/adapters/hooks.ts`, không thuộc vùng này): gắn `ev.ok = false` cho sự kiện `turn_stop` sinh từ `StopFailure` (và `ev.ok = true` cho `Stop`). Hiện `turnSummary` chỉ nhận ra lỗi qua tiền tố `"Lỗi: "` của `message`, nên một câu trả lời cuối bình thường bắt đầu bằng "Lỗi:" sẽ bị gắn nhầm là lỗi.
10. **Cài đặt › Agent**: các trường đã có trong `AgentsSettings.insight` / `sessions` là đủ; nên có công tắc `completionSummary`, ngưỡng ngữ cảnh, `usageWarn`, `anomaly.*`, `hideOlderHours`.

## Giới hạn

- Hạn mức là của TÀI KHOẢN: mỗi (agent, cửa sổ) chỉ có một cảnh báo dù nhiều phiên; nó gắn vào phiên hoạt động gần nhất của agent đó.
- `usage-fast` dùng `fullIn` của `UsageTracker` (cần ≥ 5 phút mẫu) nên không phát hiện ngay đầu cửa sổ.
- `spend_limit` không có `period` (tài liệu nói có thể vắng) được vẽ với chu kỳ 30 ngày mặc định; nhãn "30d" khi đó là mặc định, không phải số đọc được.
- `toolCalls`/`filesChanged` của tóm tắt đếm từ dòng thời gian (trần 200 mục): lượt dài hơn 200 bước thì bỏ hai số này thay vì đếm sai. Sửa bằng `apply_patch` của Codex không được tính là sửa file (reducer cũng không tính).
- "Cần tôi" = phiên `waiting` hoặc có yêu cầu quyền trong `snap.permissions`; câu hỏi `AskUserQuestion` đi qua cùng đường quyền nên cũng được tính.
- Chọn cửa sổ ở macOS chưa kiểm chứng (giữ nguyên logic cũ, chỉ thêm mã lý do `remote`/`not-found`).
- Nhiều cửa sổ Windows Terminal cùng tiến trình mà không cửa sổ nào có tên dự án/tên phiên trong tiêu đề: chọn cửa sổ trên cùng và báo `ambiguous` (giao diện nhắc người dùng).
- Ô đổi tên tại chỗ xin bàn phím qua `island:keyboard` như ô nhập của LaunchBar; chưa thử bằng bộ gõ tiếng Việt trong app thật (đã chặn Enter khi đang gõ IME).
