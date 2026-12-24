import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MAX_IDLE_MS } from "../../src/core/activity-holds";
import { holdsNow, onHoldExpired, resetHolds, setHold, touchHold, watchDrafts } from "../../src/renderer/holds";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); resetHolds(); });
afterEach(() => { resetHolds(); vi.useRealTimers(); });

describe("kho hold phía renderer", () => {
  it("bật/tắt và giữ thứ tự", () => {
    setHold("live", true); setHold("draft", true);
    expect(holdsNow().map((h) => h.reason)).toEqual(["live", "draft"]);
    setHold("live", false);
    expect(holdsNow().map((h) => h.reason)).toEqual(["draft"]);
  });
  it("hold bị bỏ quên được thả đúng hạn và BÁO; hold còn được chạm thì sống tiếp", () => {
    const got: string[][] = [];
    const off = onHoldExpired((r) => got.push([...r]));
    setHold("drag", true); setHold("live", true);
    vi.advanceTimersByTime(HOLD_MAX_IDLE_MS.drag - 1000);
    touchHold("live");
    vi.advanceTimersByTime(2000);
    expect(holdsNow().map((h) => h.reason)).toEqual(["live"]);
    expect(got).toEqual([["drag"]]);
    vi.advanceTimersByTime(HOLD_MAX_IDLE_MS.live + 2000);
    expect(holdsNow()).toHaveLength(0);
    expect(got).toEqual([["drag"], ["live"]]);
    off();
  });
});

describe("watchDrafts: đang gõ ở BẤT KỲ ô nhập nào là một hold", () => {
  type Fake = { tagName: string; value: string; type?: string; isConnected: boolean; isContentEditable: boolean; textContent: string };
  const field = (value = ""): Fake => ({ tagName: "TEXTAREA", value, isConnected: true, isContentEditable: false, textContent: "" });
  function doc() {
    const h: Record<string, (e: unknown) => void> = {};
    return { d: { addEventListener: (t: string, f: (e: unknown) => void) => { h[t] = f; }, removeEventListener: (t: string) => { delete h[t]; } } as unknown as Document, fire: (t: string, target: unknown) => h[t]?.({ target }) };
  }
  it("có chữ ⇒ giữ; xóa hết ⇒ thả; ô bị gỡ khỏi trang ⇒ thả (kể cả quên)", () => {
    const { d, fire } = doc();
    const off = watchDrafts(d);
    const f = field("xin chào");
    fire("input", f);
    expect(holdsNow().map((h) => h.reason)).toEqual(["draft"]);
    f.value = ""; fire("input", f);
    expect(holdsNow()).toHaveLength(0);
    const g = field("nháp"); fire("input", g);
    expect(holdsNow()).toHaveLength(1);
    g.isConnected = false; vi.advanceTimersByTime(4100);
    expect(holdsNow()).toHaveLength(0);
    off();
  });
  // Lỗi "mất chữ đầu": hold đổi làm App vẽ lại NGAY. Nếu đổi hold trước khi React (gắn ở #root, dưới document) kịp ghi chữ vào state,
  // ô nhập có điều khiển bị vẽ lại bằng giá trị cũ và chữ vừa gõ mất. Vì vậy chỉ được đổi hold SAU khi sự kiện đã qua #root (pha nổi bọt).
  it("không đổi hold trước khi ứng dụng kịp nhận chữ (chữ đầu và lần xóa sạch ô không bị ghi đè)", () => {
    const capture: Array<(e: unknown) => void> = [], bubble: Array<(e: unknown) => void> = [];
    const d = {
      addEventListener: (_t: string, f: (e: unknown) => void, o?: boolean) => { (o ? capture : bubble).push(f); },
      removeEventListener: () => {},
    } as unknown as Document;
    const off = watchDrafts(d);
    const seenByApp: number[] = [];
    const typeInto = (target: unknown) => {
      for (const f of capture) f({ target });
      seenByApp.push(holdsNow().length); // lúc React chạy onChange
      for (const f of bubble) f({ target });
    };
    const f = field("x");
    typeInto(f);
    expect(holdsNow().map((h) => h.reason)).toEqual(["draft"]);
    f.value = "";
    typeInto(f);
    expect(holdsNow()).toHaveLength(0);
    expect(seenByApp).toEqual([0, 1]);
    off();
  });
  it("chữ bỏ dở không giữ island mãi: hết hạn sau lần gõ cuối", () => {
    const { d, fire } = doc();
    const off = watchDrafts(d);
    fire("input", field("dở dang"));
    expect(holdsNow()).toHaveLength(1);
    vi.advanceTimersByTime(HOLD_MAX_IDLE_MS.draft + 5000);
    expect(holdsNow()).toHaveLength(0);
    off();
  });
  it("phần tử không phải ô văn bản (nút, checkbox) bị bỏ qua", () => {
    const { d, fire } = doc();
    const off = watchDrafts(d);
    fire("input", { tagName: "INPUT", type: "checkbox", value: "on", isConnected: true, isContentEditable: false, textContent: "" });
    fire("input", { tagName: "BUTTON", isConnected: true, isContentEditable: false, textContent: "x" });
    expect(holdsNow()).toHaveLength(0);
    off();
  });
});
