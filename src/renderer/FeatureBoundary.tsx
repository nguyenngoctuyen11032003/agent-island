import { Component, type ReactNode } from "react";
import { Icon } from "./icons";
import { LangContext, t, type Lang } from "./i18n";

/**
 * Khung bắt lỗi cho phần giao diện của MỘT tính năng (tab island, trang Cài đặt): lỗi render chỉ thay phần đó bằng biểu tượng cảnh báo
 * + nút thử lại, không làm sập cả island / cửa sổ Cài đặt (ErrorBoundary chung sẽ tải lại toàn bộ).
 */
export class FeatureBoundary extends Component<{ id: string; children: ReactNode }, { err: Error | null }> {
  static override contextType = LangContext;
  declare context: Lang;
  override state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  override componentDidCatch(err: Error) { console.error(`[${this.props.id}]`, err); }
  override render() {
    if (!this.state.err) return this.props.children;
    const lang = this.context ?? "vi";
    return (
      <div role="alert" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: "16px 12px", textAlign: "center", fontSize: 12.5 }}>
        <b style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="warn" size={14} />{t(lang, "featureError")}</b>
        <small style={{ opacity: 0.65, maxWidth: 380, overflowWrap: "anywhere" }}>{this.props.id}: {this.state.err.message}</small>
        <button type="button" onClick={() => this.setState({ err: null })}>{t(lang, "retry")}</button>
      </div>
    );
  }
}
