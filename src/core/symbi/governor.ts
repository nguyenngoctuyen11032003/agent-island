// Bộ tự hạ chất lượng của thú cưng: nhìn khoảng cách giữa các khung và giá một khung rồi chọn mức vẽ. Thuần, không đồng hồ riêng.
// Thứ tự hạ: lớp sáng, hạt → độ phân giải → cuối cùng mới tới nhịp dưới 60.
export interface Quality { /** 2 = đủ, 1 = bớt lớp sáng và hạt, 0 = tối giản */ detail: 0 | 1 | 2; /** độ phân giải khối dựng, trượt êm giữa các mức */ res: number; /** vẽ một lần mỗi chừng này nhịp màn hình */ every: number }
export interface Governor {
  readonly q: Quality;
  readonly level: number;
  /** một khung đang chạy liên tục: cách khung trước `gap` ms, tính và vẽ hết `cost` ms */
  feed(gap: number, cost: number): Quality;
  /** vừa nghỉ xong: khoảng cách kế tiếp không nói lên điều gì */
  rest(): void;
  /** tần số quét của màn hình đang đứng */
  screen(hz: number): void;
}

/** Màn hình nhanh thì vẽ cách nhịp, thưa nhất có thể mà vẫn từ chừng này khung/giây (120 → 60, 144 → 72, 165 → 82): cách đều nên vẫn mượt, còn CPU bớt gần nửa. */
const ENOUGH = 58;
/** đuối: quá chừng này phần khung bị trễ, hoặc một khung ăn quá chừng này phần nhịp; khỏe: dưới các mức thấp hơn hẳn, để không qua lại ở ranh giới */
const LATE_BAD = 0.2, LATE_GOOD = 0.05, COST_BAD = 0.6, COST_GOOD = 0.3;
/** ms: cửa sổ xét; phải khỏe liền bao lâu mới thử lên; vừa lên mà đuối lại trong khoảng này thì lần sau đợi gấp đôi */
const WINDOW = 500, UP_MS = 6000, UP_MAX = 96_000, REGRET = 12_000;
/** độ phân giải trượt nhanh lúc xuống, chậm lúc lên (phần mỗi giây) */
const FALL = 1.6, RISE = 0.4;

function ladder(hz: number): Quality[] {
  const out: Quality[] = [];
  let every = Math.max(1, Math.floor(hz / ENOUGH));
  const add = (detail: 0 | 1 | 2, res: number) => out.push({ detail, res, every });
  add(2, 1); add(1, 1); add(1, 0.75); add(0, 0.75); add(0, 0.55);
  while (hz / (every + 1) >= 29) { every++; add(0, 0.55); }
  return out;
}

export function createGovernor(first = 60): Governor {
  let hz = first, steps = ladder(hz), at = 0, res = 1, frames = 0, late = 0, cost = 0, span = 0, bad = 0, good = 0, need = UP_MS, since = Infinity, fresh = true;
  const q: Quality = { ...steps[0]! };
  const clear = () => { frames = late = cost = span = 0; };
  const go = (n: number) => { if (n > at) { if (since < REGRET) need = Math.min(UP_MAX, need * 2); since = Infinity; } else since = 0; at = n; bad = good = 0; clear(); q.detail = steps[at]!.detail; q.every = steps[at]!.every; };
  return {
    get q() { return q; },
    get level() { return at; },
    feed(gap, ms) {
      if (fresh || !(gap > 0) || gap > 1000) { fresh = false; return q; }
      const beat = (1000 / hz) * q.every;
      frames++; span += gap; cost += ms; if (gap > beat * 1.5) late++;
      since += gap;
      const to = steps[at]!.res, d = gap / 1000; res = res > to ? Math.max(to, res - FALL * d) : Math.min(to, res + RISE * d); q.res = Math.round(res * 20) / 20;
      if (span < WINDOW) return q;
      const l = late / frames, c = cost / frames / beat, was = span; clear();
      if (l > LATE_BAD || c > COST_BAD) {
        good = 0;
        // quá nửa số khung trễ thì hạ ngay, không thì đợi hai cửa sổ liền để một cú khựng lẻ không tính
        if ((++bad >= 2 || l > 0.5) && at < steps.length - 1) go(at + 1);
      } else {
        bad = 0; good = l < LATE_GOOD && c < COST_GOOD ? good + was : 0;
        if (at > 0 && good >= need) go(at - 1);
        // đã trụ lâu ở mức cao: quên lần hụt trước
        if (since > UP_MAX && since !== Infinity) need = UP_MS;
      }
      return q;
    },
    rest() { fresh = true; clear(); },
    screen(n) { if (!(n > 0) || Math.round(n) === Math.round(hz)) return; hz = n; steps = ladder(hz); at = 0; need = UP_MS; since = Infinity; bad = good = 0; clear(); Object.assign(q, steps[0], { res: q.res }); },
  };
}
