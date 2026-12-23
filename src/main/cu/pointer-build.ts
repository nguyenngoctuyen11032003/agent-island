/** Từ Windows 10 2004 (19041) cửa sổ được bảo vệ BIẾN MẤT khỏi ảnh chụp (WDA_EXCLUDEFROMCAPTURE); bản cũ hơn hiện thành ô ĐEN, che đúng chỗ trợ lý cần nhìn. */
export function hidesFromCapture(release: string): boolean {
  const [major = 0, , build = 0] = release.split(".").map(Number);
  return major > 10 || (major === 10 && build >= 19_041);
}
