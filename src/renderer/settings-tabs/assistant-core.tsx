import type { ReactNode } from "react";
import { ConfirmButton, Group, Num, Ok, Row, Toggle } from "../settings-ui";
import type { SettingsCtx } from "./ctx";

/**
 * Khối lõi "Kết nối Claude" của trang Trợ lý (cách kết nối CLI/API, Claude CLI, model, tra web, API key, trạng thái agent,
 * giới hạn token). Tách nguyên văn từ Settings.tsx, không đổi hành vi. Chủ sở hữu: ux-set-assist.
 * Hàm thuần, GỌI trực tiếp `AssistantCore(ctx)` (không dùng như thẻ, không hook): xem ctx.ts.
 */
export function AssistantCore(c: SettingsCtx): ReactNode {
  const { s, d, vi, dv, set, cli, key, setKey, saveKey, busy, working, models, setModels, run, setMsg, load } = c;
  return (
      <Group title={vi ? "Kết nối Claude" : "Claude connection"}>
        <Row title={vi ? "Cách kết nối" : "Connection"} def={dv("assistantProvider", undefined, { cli: "CLI" })} desc={vi ? "CLI dùng tài khoản Claude đã đăng nhập trên máy, không cần API key." : "CLI uses the Claude account you are signed in with; no API key needed."}>
          <div className="seg" role="group" aria-label={vi ? "Cách kết nối" : "Connection"}><button className={s.assistantProvider === "cli" ? "on" : ""} aria-pressed={s.assistantProvider === "cli"} onClick={() => set({ assistantProvider: "cli" })}>CLI</button><button className={s.assistantProvider === "api" ? "on" : ""} aria-pressed={s.assistantProvider === "api"} onClick={() => set({ assistantProvider: "api" })}>API key</button></div>
        </Row>
        {s.assistantProvider === "cli" ? (
          <>
            <Row title="Claude CLI" desc={vi ? "Chạy ở thư mục trung lập, tắt công cụ và MCP, không lưu phiên, không hiện như một agent." : "Runs in a neutral folder, tools and MCP off, no saved session, never shown as an agent."}>
              {cli === null ? <span className="spin" role="status" aria-label={vi ? "Đang kiểm tra" : "Checking"} /> : cli.found ? <Ok>{vi ? "Đã kết nối" : "Connected"}{cli.version ? ` · ${cli.version}` : ""}</Ok> : <span className="err">{vi ? "Không thấy lệnh `claude`" : "`claude` not found"}</span>}
            </Row>
            <Row title="Model" def={dv("assistantModel", undefined, { "": vi ? "Mặc định của Claude CLI" : "Claude CLI default" })} desc={vi ? "Model Claude dùng để trả lời." : "The Claude model used to answer."}>
              <select aria-label="Model" value={s.assistantModel} onChange={(e) => set({ assistantModel: e.target.value })}>
                <option value="">{vi ? "Mặc định của Claude CLI" : "Claude CLI default"}</option>
                <option value="claude-fable-5-2">Fable 5.2 — {vi ? "mạnh nhất" : "most capable"}</option>
                <option value="claude-opus-5-5">Opus 5.5</option>
                <option value="claude-sonnet-5-5">Sonnet 5.5 — {vi ? "cân bằng" : "balanced"}</option>
                <option value="claude-haiku-5-5">Haiku 5.5 — {vi ? "nhanh, rẻ nhất" : "fastest, cheapest"}</option>
                {s.assistantModel && !["claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"].includes(s.assistantModel) && <option value={s.assistantModel}>{s.assistantModel}</option>}
              </select>
            </Row>
            <Row title={vi ? "Cho phép tra web (chỉ đọc)" : "Allow read-only web search"} def={dv("assistantWeb")} desc={vi ? "Dùng khi trả lời và cho lịch “hỏi Claude”. Mặc định tắt." : "Used for answers and scheduled asks. Off by default."}><Toggle on={s.assistantWeb} onChange={(v) => set({ assistantWeb: v })} label="web" /></Row>
          </>
        ) : (
          <>
            <Row title="API key" desc={d.hasApiKey ? (vi ? "Đã lưu, mã hóa bằng kho khóa của hệ điều hành." : "Stored, encrypted by the OS keystore.") : (vi ? "Chưa có. Dùng API tính phí riêng, chỉ gửi câu hỏi tới api.anthropic.com." : "None yet. Billed API; only your question goes to api.anthropic.com.")}>
              <div className="inline">
                <input type="password" placeholder="sk-ant-…" aria-label="API key" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && key.trim()) void saveKey(); }} />
                <button disabled={!key.trim() || busy === "key"} onClick={() => void saveKey()}>{busy === "key" ? working : (vi ? "Lưu" : "Save")}</button>
                {d.hasApiKey && <ConfirmButton label={vi ? "Xóa" : "Remove"} confirm={vi ? "Xóa key?" : "Remove key?"} onConfirm={async () => { await window.island.invoke("assistant:set-key", null); void load(); }} />}
              </div>
            </Row>
            <Row title="Model" desc={vi ? "Model lấy từ API key của bạn; bấm Tải danh sách để chọn." : "Models come from your API key; press Load to pick one."}>
              <div className="inline">
                <select aria-label="Model" value={s.assistantModel} onChange={(e) => set({ assistantModel: e.target.value })}>
                  <option value="">{vi ? "(model đầu tiên từ API)" : "(first model from API)"}</option>
                  {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  {s.assistantModel && !models.some((m) => m.id === s.assistantModel) && <option value={s.assistantModel}>{s.assistantModel}</option>}
                </select>
                <button disabled={!d.hasApiKey || busy === "models"} title={d.hasApiKey ? undefined : (vi ? "Cần lưu API key trước." : "Save an API key first.")} onClick={() => void run("models", async () => { const r = await window.island.invoke<{ ok: boolean; models?: Array<{ id: string; name: string }>; message?: string }>("assistant:models"); if (r.ok) setModels(r.models ?? []); else setMsg(r.message ?? "!"); })}>{busy === "models" ? (vi ? "Đang tải…" : "Loading…") : (vi ? "Tải danh sách" : "Load")}</button>
              </div>
            </Row>
          </>
        )}
        <Row title={vi ? "Kèm trạng thái agent" : "Include agent status"} def={dv("assistantWithAgents")} desc={vi ? "Gửi kèm tình trạng các phiên Claude/Codex để trợ lý trả lời được “agent đang làm gì”." : "Send your Claude/Codex session status so the assistant can answer about them."}><Toggle on={s.assistantWithAgents !== false} onChange={(v) => set({ assistantWithAgents: v })} label="agents" /></Row>
        <Row title={vi ? "Giới hạn token / ngày" : "Daily token limit"} def={dv("assistantDailyTokens")} desc={vi ? "0 = không giới hạn." : "0 = unlimited."}><Num v={s.assistantDailyTokens} min={0} set={(n) => set({ assistantDailyTokens: n })} /></Row>
      </Group>
  );
}
