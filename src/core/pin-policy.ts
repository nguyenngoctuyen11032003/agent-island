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
