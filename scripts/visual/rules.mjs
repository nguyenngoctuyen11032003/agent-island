// Quy tắc thuần của run.mjs (tách ra để test được).

/**
 * Chỗ giữ ảnh chuẩn. Ngân sách repo < 5 MB cho 2 ngôn ngữ: ảnh DPI 1 và ảnh island lõi (viên thuốc, thông báo, trang chủ) ở DPI 2
 * nằm trong git (~4,4 MB); ảnh DPI 2 của các tab dock và của trang Cài đặt (to, nền kính nhiều sắc độ) chỉ giữ ở `_local/`
 * (bỏ qua git, từng máy tự tạo bằng --update); trong git vẫn có băm của chúng trong manifest.json.
 * @param {string} id dạng "<ngôn ngữ>/<tên>@<dpi>x", ví dụ "vi/tab-02@2x"
 */
export function storeFor(id) {
  return /@2x$/.test(id) && /\/(tab-|settings-)/.test(id) ? "local" : "git";
}

/** Mã ảnh: "<ngôn ngữ>/<tên>@<dpi>x". */
export const imageId = (lang, name, dpr) => `${lang}/${name}@${dpr}x`;
