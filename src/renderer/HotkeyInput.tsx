import { useEffect, useState } from "react";
import { captureAccelerator, isModifierKey, prettyAccelerator, sameAccelerator } from "../core/hotkey";
import { HOTKEY_WARNING_TEXT, hotkeyWarning } from "../core/hotkey-reserved";
import { Icon } from "./icons";
import { useRowTitle } from "./settings-ui";
import { isRealKey } from "./i18n/ime";

const isMac = navigator.platform.toLowerCase().includes("mac");

/** Ô ghi phím tắt: bấm vào, nhấn tổ hợp muốn dùng là xong. Backspace/Delete hoặc nút ✕ để xóa; Esc để hủy. */
/** `def`: phím mặc định — có thì hiện nút "Đặt lại" khi khác mặc định. Cảnh báo (không chặn) khi trùng phím của Windows / thao tác quen thuộc. */
export function HotkeyInput({ v, onChange, vi, failed, others, def }: { v: string; onChange(v: string): void; vi: boolean; failed?: string[]; others: Array<{ label: string; v: string }>; def?: string }) {
  const [rec, setRec] = useState(false);
  const [held, setHeld] = useState("");
  const [err, setErr] = useState("");
  const rowTitle = useRowTitle();
  const name = `${vi ? "Phím tắt" : "Shortcut"}${rowTitle ? `: ${rowTitle}` : ""}`;
  // Khi đang ghi, tạm nhả phím tắt toàn cục; nhả xong (hoặc đóng trang) thì đăng ký lại.
  useEffect(() => {
    if (!rec) return;
    void window.island.invoke("hotkeys:pause");
    return () => { void window.island.invoke("hotkeys:resume"); };
  }, [rec]);
  const clash = !rec && v && failed?.some((f) => sameAccelerator(f, v));
  const warn = !rec && v ? hotkeyWarning(v) : null;
  const canReset = def !== undefined && !rec && !sameAccelerator(v, def) && !(v === "" && def === "");

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!rec) { if (isRealKey(e) || e.key === " ") { e.preventDefault(); setRec(true); } return; }
    // Tab phải thoát được khỏi ô đang ghi (trước đây bị nuốt: bàn phím kẹt trong ô cho tới khi nhấn Esc).
    if (e.key === "Tab") { setRec(false); setHeld(""); setErr(""); return; }
    e.preventDefault(); e.stopPropagation();
    if (e.key === "Escape") { setRec(false); setHeld(""); setErr(""); return; }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) { setRec(false); setErr(""); onChange(""); return; }
    const k = e.nativeEvent;
    if (isModifierKey(k.code)) { setHeld([k.ctrlKey && "Ctrl", k.altKey && "Alt", k.shiftKey && "Shift", k.metaKey && (isMac ? "⌘" : "Win")].filter(Boolean).join(" + ")); return; }
    const r = captureAccelerator(k, isMac);
    if (!r.ok) { setErr(r.reason === "need-modifier" ? (vi ? "Cần kèm Ctrl, Alt hoặc Win (phím F thì dùng riêng được)." : "Add Ctrl, Alt or Win (F-keys can stand alone).") : (vi ? "Phím này không dùng làm phím tắt được." : "This key can't be used.")); return; }
    const dup = others.find((o) => sameAccelerator(o.v, r.accelerator));
    if (dup) { setErr(vi ? `Đã dùng cho “${dup.label}”.` : `Already used for “${dup.label}”.`); return; }
    setErr(""); setRec(false); setHeld("");
    if (r.accelerator !== v) onChange(r.accelerator);
  };
  const onKeyUp = () => { if (rec) setHeld(""); };

  return (
    <div className="hk">
      <div className={`hk-box ${rec ? "rec" : ""} ${clash ? "bad" : ""}`} role="button" tabIndex={0} aria-label={`${name}. ${v ? prettyAccelerator(v, isMac) : (vi ? "Chưa đặt" : "Not set")}`} aria-pressed={rec}
        onClick={() => { setRec(true); setErr(""); }} onFocus={() => undefined} onBlur={() => { setRec(false); setHeld(""); setErr(""); }}
        onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        {rec ? <span className="hk-hint" role="status">{held || (vi ? "Nhấn tổ hợp phím…" : "Press a key combo…")}</span>
          : v ? <span className="hk-keys">{prettyAccelerator(v, isMac).split(" + ").map((p, i) => <kbd key={i}>{p}</kbd>)}</span>
            : <span className="hk-off">{vi ? "Chưa đặt — bấm để ghi" : "Not set — click to record"}</span>}
        {v && !rec && <button type="button" className="hk-x" title={vi ? "Xóa phím tắt" : "Clear shortcut"} aria-label={`${vi ? "Xóa phím tắt" : "Clear shortcut"}${rowTitle ? `: ${rowTitle}` : ""}`} onMouseDown={(e) => e.preventDefault()} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onChange(""); }}><Icon name="x" size={12} /></button>}
      </div>
      {def !== undefined && canReset && <button type="button" className="hk-reset" onClick={() => onChange(def)} aria-label={`${vi ? "Đặt lại phím mặc định" : "Reset to default"}${rowTitle ? `: ${rowTitle}` : ""}`}>{vi ? "Đặt lại mặc định" : "Reset to default"}{def ? ` (${prettyAccelerator(def, isMac)})` : ""}</button>}
      {warn && !err && !clash && <div className="hk-warn" role="status">{HOTKEY_WARNING_TEXT[warn][vi ? "vi" : "en"]}</div>}
      {(err || clash) && <div className="hk-err" role="alert">{err || (vi ? "Không đăng ký được: phím này đang bị ứng dụng khác dùng. Hãy chọn tổ hợp khác." : "Could not register: another app uses this. Pick another combo.")}</div>}
    </div>
  );
}
