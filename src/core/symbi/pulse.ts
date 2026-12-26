// Nhịp thật của lớp phủ. Tần số quét Windows báo có khi không phải nhịp trang vẽ được gọi (nhiều màn hình, máy từ xa, tiết kiệm pin): tin nhầm thì vẽ cách nhịp sẽ còn 15 khung/giây.
// Máy vẽ không kịp cũng làm nhịp dài ra y như màn hình chậm (phần tô và ghép hình không đo được), nên chỉ đo ở nhịp sạch: nhịp này và nhịp liền trước đều không vẽ gì.
export interface Pulse {
  /** một nhịp vừa qua: cách nhịp trước `gap` ms, trong đó có vẽ hay không */
  feed(gap: number, painted: boolean): void;
  /** đang cần đo: giữa hai khung phải chừa ít nhất chừng này nhịp thì mới có nhịp sạch. 1 = không cần */
  readonly room: number;
  /** tần số nên dùng khi main báo `said` Hz */
  hz(said: number): number;
  /** vòng vẽ vừa dừng */
  rest(): void;
}
/** Đo chừng này nhịp sạch, lấy nhịp ngắn thứ nhì: máy bận chỉ làm nhịp dài thêm chứ không ngắn đi */
const NEED = 6;
/** nhịp thật dài hơn số báo chừng này lần mới tin là khác */
const SLOWER = 1.08;
/** Màn hình nhanh có loại tự đổi tần số: chạy cộng dồn chừng này ms thì sau lần nghỉ kế tiếp đo lại. Dưới mức FAST thì chừa nhịp là thấy khựng nên chỉ đo một lần, lúc thú mới hiện */
const STALE = 60_000, FAST = 116;

export function createPulse(): Pulse {
  let gaps: number[] = [], told = 0, use = 0, known = false, before = true, age = 0;
  return {
    get room() { return known ? 1 : 3; },
    feed(gap, painted) {
      const clean = !painted && !before; before = painted; if (!(gap > 0) || gap > 1000) return;
      age += gap; if (known || !clean || !(told > 0)) return;
      gaps.push(gap); if (gaps.length < NEED) return;
      const m = gaps.sort((a, b) => a - b)[1]!; use = m > (SLOWER * 1000) / told ? 1000 / m : told; known = true; gaps = []; age = 0;
    },
    hz(said) { if (said !== told) { told = use = said; known = false; gaps = []; } return use; },
    rest() { before = true; gaps = []; if (told >= FAST && age > STALE) known = false; },
  };
}
