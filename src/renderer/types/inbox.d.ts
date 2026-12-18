// Kiểu IPC renderer cho "inbox" (vùng M2-ui), khớp INBOX_CHANNELS trong src/core/inbox-ipc.ts.
// Chữ ký tham số là đề xuất của phía renderer (hợp đồng chỉ chốt tên kênh + kiểu trả về): xem NOTES/inbox-ui.md.
import type {
  InboxCounts, InboxDigest, InboxExplain, InboxHealthView, InboxListResult, InboxMarkAction, InboxQuery, InboxSelfTestResult, InboxSettings,
} from "../../core/inbox-ipc";

export {};
declare global {
  interface IslandApi {
    inbox: {
      methods: {
        list(q: InboxQuery): Promise<InboxListResult>;
        /** Một tin. Trả false nếu id không còn. */
        mark(id: string, action: InboxMarkAction): Promise<boolean>;
        /** Nhiều tin (thẻ "Bạn đã bỏ lỡ", cả nhóm). ids rỗng/thiếu = mọi tin chưa đọc. Trả số tin đã đổi. */
        markAll(action: "read" | "handled", ids?: string[]): Promise<number>;
        /** Hoãn tới `until` (epoch ms). */
        snooze(ids: string[], until: number): Promise<boolean>;
        explain(id: string): Promise<InboxExplain | null>;
        health(): Promise<InboxHealthView[]>;
        selfTest(): Promise<InboxSelfTestResult>;
        wipe(): Promise<boolean>;
        settings(): Promise<InboxSettings>;
        /** Ghi một phần; main kiểm tra và trả bản đã lưu. */
        setSettings(patch: Partial<InboxSettings>): Promise<InboxSettings>;
        /** Tóm tắt "Bạn đã bỏ lỡ" đang chờ (null = không có). */
        digest(): Promise<InboxDigest | null>;
        /** Đóng thẻ "Bạn đã bỏ lỡ" có ghi nhớ: lần hỏi `digest` kế không trả lại các tin đó. Trả số tin đã đánh dấu. */
        dismissDigest(): Promise<number>;
        /** Mở tin (deepLink do main giữ) hoặc "fix:<sourceId>" = mở fixUri mà MAIN đang giữ cho nguồn đó. */
        open(id: string): Promise<boolean>;
      };
      events: { changed: { counts?: InboxCounts; topPriority?: number } | undefined };
    };
  }
}
