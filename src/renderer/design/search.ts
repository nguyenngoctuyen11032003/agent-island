/**
 * Máy trạng thái THUẦN cho ô tìm kiếm an toàn với IME (gõ tiếng Việt Telex/VNI, tiếng Trung/Nhật…):
 * khi đang soạn thảo (composition) KHÔNG phát giá trị ra ngoài, nếu không danh sách sẽ lọc theo chữ cái dở dang ("d" → "đ").
 * Phát giá trị cuối khi `compositionend`.
 */
export interface SearchState { composing: boolean }
export type SearchEvent =
  | { kind: "input"; value: string; isComposing?: boolean }
  | { kind: "compositionstart" }
  | { kind: "compositionend"; value: string }
  | { kind: "clear" };
export interface SearchStep { state: SearchState; /** Giá trị cần báo cho cha (undefined = chưa báo). */ emit?: string }

export const SEARCH_IDLE: SearchState = { composing: false };

export function searchStep(state: SearchState, ev: SearchEvent): SearchStep {
  switch (ev.kind) {
    case "compositionstart": return { state: { composing: true } };
    case "compositionend": return { state: { composing: false }, emit: ev.value };
    case "clear": return { state: { composing: false }, emit: "" };
    case "input": return state.composing || ev.isComposing ? { state } : { state, emit: ev.value };
  }
}
