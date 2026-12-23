/**
 * Chép chữ vào clipboard, trả về có chép được không. `navigator.clipboard` từ chối khi trang chưa có focus (island không cướp focus),
 * nên lỗi thì chép qua sự kiện `copy` của chính cú bấm.
 */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* thử cách dưới */ }
  const put = (e: ClipboardEvent) => { e.preventDefault(); e.stopPropagation(); e.clipboardData?.setData("text/plain", text); };
  document.addEventListener("copy", put, true);
  try { return document.execCommand("copy"); } catch { return false; } finally { document.removeEventListener("copy", put, true); }
}
