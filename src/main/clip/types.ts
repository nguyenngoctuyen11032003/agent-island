import type { ClipStatus } from "../../core/m8-types";

/** Mã hóa cục bộ do người tích hợp cắm (safeStorage của Electron). Không khả dụng → lịch sử KHÔNG ghi ra đĩa. */
export interface SecretBox {
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
  available(): boolean;
}

/** Hỏi ứng dụng đang ở tiền cảnh (chỉ tên tiến trình, vd "KeePass.exe"). undefined = không biết. */
export interface ClipForeground {
  appName(): Promise<string | undefined>;
}

/** Dán Ctrl+V vào ứng dụng đang ở tiền cảnh. Trả true nếu đã gửi phím. Người tích hợp cắm; không có thì chỉ ghi vào clipboard. */
export type SendPaste = () => Promise<boolean> | boolean;

/** ClipStatus + trường phụ (thêm, không đổi nghĩa trường cũ). */
export interface ClipStatusEx extends ClipStatus {
  /** Cài đặt "lưu đĩa" đang bật (kể cả khi chưa mã hóa được nên thực tế vẫn chỉ RAM). */
  persistWanted: boolean;
  /** Đang có bộ theo dõi chạy (module clipboard đã khởi động và `enabled`). */
  watching: boolean;
}
