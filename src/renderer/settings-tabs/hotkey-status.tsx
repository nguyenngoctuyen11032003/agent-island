import { useCallback, useEffect, useState } from "react";
import { prettyAccelerator } from "../../core/hotkey";
import { suggestAccelerators, type HotkeyState, type HotkeyStatus } from "../../core/hotkey-registry";
import { Row } from "../settings-ui";

/** Chẩn đoán phím tắt: trạng thái THẬT đọc từ tiến trình chính (globalShortcut.isRegistered), nút "Thử" chạy đúng hàm xử lý đã đăng ký. */

const LABEL: Record<string, { vi: string; en: string }> = {
  hotkey: { vi: "Bung / thu island", en: "Toggle island" },
  assistantHotkey: { vi: "Mở / đóng trợ lý", en: "Open / close assistant" },
  liveHotkey: { vi: "Nói chuyện trực tiếp", en: "Talk live" },
  voiceHotkey: { vi: "Nói để ra lệnh", en: "Push to talk" },
  orbChatHotkey: { vi: "Trò chuyện với AI (bóng)", en: "Chat with AI (orb)" },
  launcherHotkey: { vi: "Tìm nhanh (launcher)", en: "Quick search" },
  profileHotkey: { vi: "Đổi hồ sơ", en: "Switch profile" },
  nextNeedsHotkey: { vi: "Nhảy tới phiên agent cần tôi", en: "Jump to the agent session that needs me" },
  focusHotkey: { vi: "Tập trung vào island", en: "Focus island" },
  quickNoteHotkey: { vi: "Ghi nhanh", en: "Quick note" },
};

export function stateText(vi: boolean, st: HotkeyStatus): string {
  const r = st.reason;
  switch (st.state as HotkeyState) {
    case "registered": return vi ? "Đang hoạt động" : "Active";
    case "conflict": return r === "released" ? (vi ? "Đang tạm nhả (đang ghi phím)" : "Paused while recording") : (vi ? "Bị ứng dụng khác chiếm" : "Taken by another app");
    case "invalid": return vi ? "Tổ hợp không hợp lệ" : "Invalid combo";
    case "duplicate": return vi ? `Trùng với “${(LABEL[r ?? ""]?.[vi ? "vi" : "en"]) ?? r}”` : `Same as “${(LABEL[r ?? ""]?.en) ?? r}”`;
    case "disabled": return r === "feature-orbchat" ? (vi ? "Tắt (bật công tắc ở trên)" : "Off (turn on the switch above)") : r === "feature-launcher" ? (vi ? "Tắt (bật Launcher ở Tính năng)" : "Off (turn on Launcher in Features)") : r === "module-agents" ? (vi ? "Tắt (bật module Agent ở Tính năng)" : "Off (turn on the Agents module in Features)") : (vi ? "Tắt (bật module Trợ lý ở Tính năng)" : "Off (turn on the Assistant module in Features)");
    default: return vi ? "Chưa đặt" : "Not set";
  }
}

/** rev: chuỗi đổi mỗi khi người dùng sửa phím/bật tắt (kéo lại trạng thái sau khi main đăng ký xong). */
export function HotkeyStatusPanel({ vi, rev }: { vi: boolean; rev: string }) {
  const [list, setList] = useState<HotkeyStatus[]>([]);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const refresh = useCallback(() => {
    void window.island.invoke("hotkeys:status").then((r) => { if (Array.isArray(r)) setList(r as HotkeyStatus[]); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    refresh();
    const t = [setTimeout(refresh, 300), setTimeout(refresh, 1500)];
    return () => t.forEach(clearTimeout);
  }, [refresh, rev]);
  useEffect(() => { window.addEventListener("focus", refresh); return () => window.removeEventListener("focus", refresh); }, [refresh]);

  const test = async (st: HotkeyStatus) => {
    const r = (await window.island.invoke("hotkeys:test", st.id).catch(() => null)) as { ok: boolean; ran: boolean; status: HotkeyStatus[] } | null;
    if (r?.status) setList(r.status);
    const text = !r || !r.ok ? (vi ? "Không chạy được: phím chưa đăng ký." : "Failed: the shortcut is not registered.")
      : r.ran ? (vi ? "Đã chạy thử đúng chức năng của phím này." : "Ran this shortcut's action.") : (vi ? "Phím đã đăng ký (không tự mở mic)." : "Shortcut is registered (the mic is not opened).");
    setMsg((m) => ({ ...m, [st.id]: text }));
  };

  const taken = list.map((x) => x.accelerator);
  const shown = list.filter((x) => x.state !== "empty");
  if (!shown.length) return null;
  return (
    <Row stack title={vi ? "Trạng thái phím tắt" : "Shortcut status"} desc={vi ? "Kiểm tra thật từ hệ điều hành, không phải chỉ giao diện." : "Checked against the operating system, not just the UI."}>
      <ul className="hks" aria-live="polite">
        {shown.map((st) => {
          const bad = st.state === "conflict" || st.state === "invalid" || st.state === "duplicate";
          const lab = LABEL[st.id]?.[vi ? "vi" : "en"] ?? st.id;
          return (
            <li key={st.id} className={`hks-row ${st.state}`}>
              <span className="hks-name">{lab}</span>
              <kbd className="hks-key">{prettyAccelerator(st.accelerator)}</kbd>
              <span className={`hks-badge ${bad ? "bad" : st.state === "registered" ? "ok" : "off"}`}>{stateText(vi, st)}</span>
              {st.state === "registered" && <button type="button" className="hks-test" onClick={() => void test(st)}>{vi ? "Thử" : "Test"}</button>}
              {bad && st.state !== "duplicate" && <span className="hks-hint">{vi ? "Gợi ý: " : "Try: "}{suggestAccelerators(taken).map((a) => prettyAccelerator(a)).join(" · ")}</span>}
              {msg[st.id] && <span className="hks-msg" role="status">{msg[st.id]}</span>}
            </li>
          );
        })}
      </ul>
    </Row>
  );
}
