import { Component, type ReactNode } from "react";

/** Lỗi giao diện không được làm cửa sổ trống trơn: hiện thông báo + nút tải lại; island trả chuột cho ứng dụng bên dưới. */
export class ErrorBoundary extends Component<{ children: ReactNode; island?: boolean }, { err: Error | null }> {
  override state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  override componentDidCatch(err: Error) {
    console.error(err);
    if (this.props.island) { void window.island.invoke("island:hit", false); void window.island.invoke("island:keyboard", false); setTimeout(() => location.reload(), 4000); }
  }
  override render() {
    if (!this.state.err) return this.props.children;
    // <html lang> do syncHtmlLang giữ khớp ngôn ngữ đã chọn; chưa có thì theo ngôn ngữ trình duyệt (= Windows).
    const hl = document.documentElement.lang;
    const vi = hl ? hl !== "en" : navigator.language.toLowerCase().startsWith("vi");
    return (
      <div className={this.props.island ? "eb eb-island" : "eb"} role="alert">
        <b>{vi ? "Có lỗi giao diện" : "Something went wrong"}</b>
        <small>{this.state.err.message}</small>
        {!this.props.island && <button onClick={() => location.reload()}>{vi ? "Tải lại" : "Reload"}</button>}
      </div>
    );
  }
}
