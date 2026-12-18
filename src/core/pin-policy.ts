/**
 * Chính sách ghim island (hàm thuần, không import electron / renderer).
 *
 * Hai loại ghim:
 *  - "soft": mở do bấm viên thuốc/thông báo hoặc cử chỉ. Tự thu khi chuột rời island, bấm ra ngoài hoặc mất focus
 *    (trước đây ghim kiểu này kẹt mở mãi, lỗi A1-04).
 *  - "hard": người dùng chủ động ghim (nút Pin, phím tắt, mở tab từ khay/phím tắt, chế độ tập trung). Chỉ thu khi họ bỏ ghim.
 */
export type PinKind = "none" | "soft" | "hard";
export type PinEvent =
  | "click-open"      // bấm viên thuốc/thông báo/cử chỉ mở
  | "pin-toggle"      // nút Pin / phím tắt bật tắt / bấm nền khung
  | "pin-hard"        // mở tab chủ động, chế độ tập trung bật
  | "unpin"           // thu hẳn (Esc, tay game, hết chế độ tập trung, lệnh thu)
  | "pointer-leave"   // chuột rời island đủ lâu
  | "outside-click"   // bấm ra ngoài island
  | "blur";           // cửa sổ mất focus

export function reducePin(kind: PinKind, ev: PinEvent): PinKind {
  switch (ev) {
    case "click-open": return kind === "none" ? "soft" : kind;
    case "pin-toggle": return kind === "hard" ? "none" : "hard"; // nút Pin: chỉ ghim cứng mới bật tắt về không
    case "pin-hard": return "hard";
    case "unpin": return "none";
    case "pointer-leave":
    case "outside-click":
    case "blur":
      return kind === "soft" ? "none" : kind;
  }
}

/**
 * Phím tắt kiểu bật/tắt (bung/thu island, mở/đóng trợ lý, nói): lần 1 mở, lần 2 thu hẳn lại.
 * `tab` = tab mà phím muốn mở ("assistant" cho trợ lý/nói); không có = phím bung/thu chung.
 * Đang mở (ghim hay chỉ rê chuột): phím chung luôn thu; phím của tab chỉ thu khi đang đúng tab đó, ngược lại chuyển sang tab.
 */
export function decideToggle(shown: { expanded: boolean; view: string }, tab?: string): "open" | "collapse" {
  if (!shown.expanded) return "open";
  return tab === undefined || shown.view === tab ? "collapse" : "open";
}
