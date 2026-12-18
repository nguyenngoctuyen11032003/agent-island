// Bộ sinh luồng sự kiện cho các test "mất tin = 0" (M11, Prompt 15.2). KHÔNG phải file test.
// Khác tests/inbox/store-helpers.genEvents: nhiều nguồn/kênh hơn (toast, api, imap, hook, ical, plugin), thời gian trải 6 giờ,
// luồng bị TRỘN HOÀN TOÀN (hoán vị cả luồng), có tin TRỄ (giao lại ở cuối luồng), nhạy cảm, hỏng. Xác định theo hạt giống.
import { createHash } from "node:crypto";
import type { IngestInput } from "../../../src/main/inbox/store";
import { makeRng, g, type Rng } from "../_pbt";

export const T0 = Date.UTC(2026, 11, 17, 8, 0, 0);
/** "Bây giờ" cố định, sau mọi receivedAt (luồng trải [T0, T0 + 6 giờ]). */
export const NOW = T0 + 8 * 3_600_000;

/** id mà store gán cho tin có externalId: sha256("v1|sourceId|externalId")[0:32]. Tính lại ở đây để kiểm ĐỘC LẬP với store. */
export const idOf = (sourceId: string, externalId: string): string =>
  createHash("sha256").update(`v1|${sourceId}|${externalId}`, "utf8").digest("hex").slice(0, 32);

export type Role = "first" | "copy" | "twin" | "dup" | "late" | "bad";
export interface Ev {
  input: IngestInput;
  /** Nhãn tin logic: mọi bản cùng nhãn phải thành ĐÚNG MỘT item. */
  label: string;
  role: Role;
}
export interface Stream {
  events: Ev[];
  /** Số tin logic (số item kỳ vọng). */
  logicals: number;
  counts: Record<Role, number>;
}

const SENDERS = ["Lan", "Minh", "Hùng", "Đức", "Thảo", "Phòng Kế toán", "Quân"];
// [nguồn logic, nguồn thực của bản "đầu", kênh, AUMID]
const FIRST_ROUTES = [
  { ls: "zalo", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Zalo.App", kind: "message" },
  { ls: "telegram", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Telegram.App", kind: "message" },
  { ls: "gmail", sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", route: "Chrome.Gmail", kind: "email" },
  { ls: "agent", sourceId: "agent", channel: "hook", reliability: "high", route: "claude", kind: "agent" },
  { ls: "calendar", sourceId: "calendar", channel: "ical", reliability: "medium", route: "ical", kind: "reminder" },
  { ls: "slack", sourceId: "plugin:slack", channel: "plugin", reliability: "medium", route: undefined, kind: "mention" },
] as const;

/**
 * Sinh `n` sự kiện (đúng n, kể cả bản trùng/sao/hỏng), đã TRỘN. Mỗi tin logic có chữ riêng nên không gộp nhầm:
 *  - 35%: có bản sao đường khác (api/imap) lệch ≤ 40 s ⇒ phải gộp thành MỘT item (không có cho agent/calendar: không có đường thứ hai);
 *  - 8%: "cặp sinh đôi" cùng chữ/người/đường, khác externalId ⇒ HAI item;
 *  - 8%: nhạy cảm (OTP) ⇒ không bao giờ gộp;
 *  - 30% bị phát lại 1–2 lần (cùng externalId) = "dup"; 5% tổng số bị giao lại ở cuối luồng = "late";
 *  - 2%: hỏng (kind lạ) ⇒ bị từ chối, không thành item.
 */
export function genStream(seed: number, n: number): Stream {
  const r = makeRng(seed);
  const out: Ev[] = [];
  const counts: Record<Role, number> = { first: 0, copy: 0, twin: 0, dup: 0, late: 0, bad: 0 };
  let logicals = 0;
  const push = (e: Ev) => { out.push(e); counts[e.role]++; };

  for (let k = 0; out.length < n; k++) {
    const fr = r.pick(FIRST_ROUTES);
    const sender = r.pick(SENDERS);
    const t = T0 + r.int(0, 6 * 3_600_000);
    const sensitive = r.bool(0.08);
    const text = `tin ${k} ${r.int(0, 1e9).toString(36)} về việc số ${k}`;
    const first: IngestInput = {
      sourceId: fr.sourceId, channel: fr.channel, reliability: fr.reliability, ...(fr.route ? { routeHint: fr.route } : {}),
      logicalSource: fr.ls, externalId: `${fr.ls}|${k}|${t}`, kind: fr.kind, receivedAt: t,
      sender: { name: sender }, title: sensitive ? "" : `${sender}: ${text}`, preview: sensitive ? "" : text, matchText: text,
      ...(sensitive ? {} : { conversation: { key: `${fr.ls}|${sender}`, kind: "dm" as const, keyQuality: "derived" as const, title: sender } }),
      priority: r.int(0, 4) as 0 | 1 | 2 | 3 | 4, sensitivity: sensitive ? "otp" : "none",
      ...(sensitive ? { otpCode: String(100000 + k) } : {}),
    };
    const group: Ev[] = [{ input: first, label: `L${k}`, role: "first" }];
    logicals++;
    const x = r.next();
    const canCopy = fr.ls === "zalo" || fr.ls === "telegram" || fr.ls === "gmail" || fr.ls === "slack";
    if (!sensitive && canCopy && fr.channel !== "plugin" && x < 0.35) {
      const viaImap = fr.ls === "gmail" && r.bool(0.5);
      group.push({
        input: {
          ...first, sourceId: `${fr.ls}:acc1`, channel: viaImap ? "imap" : "api", reliability: "high", routeHint: undefined,
          externalId: `${viaImap ? "imap" : "api"}|${fr.ls}|${k}`, receivedAt: t + r.int(-40_000, 40_000), title: `${sender}: ${text} (đủ)`,
          conversation: { key: `conv-${fr.ls}-${sender}`, kind: "dm", keyQuality: "exact", title: sender },
        },
        label: `L${k}`, role: "copy",
      });
    } else if (!sensitive && x >= 0.35 && x < 0.43) {
      group.push({ input: { ...first, externalId: `${first.externalId}|b`, receivedAt: t + r.int(0, 60_000) }, label: `L${k}b`, role: "twin" });
      logicals++;
    }
    for (const e of group.slice()) {
      if (r.bool(0.3)) for (let i = r.int(1, 2); i > 0; i--) group.push({ input: { ...e.input }, label: e.label, role: "dup" });
    }
    if (r.bool(0.02)) group.push({ input: { ...first, externalId: `bad-${k}`, kind: "bogus" as never }, label: `X${k}`, role: "bad" });
    for (const e of group) push(e);
  }
  // Cắt đúng n; nhãn nào mất bản "first" thì vẫn tính là một tin logic nếu còn bản nào khác (đếm lại từ phần còn lại).
  out.length = n;
  counts.first = counts.copy = counts.twin = counts.dup = counts.late = counts.bad = 0;
  for (const e of out) counts[e.role]++;
  logicals = new Set(out.filter((e) => e.role !== "bad").map((e) => e.label)).size;

  // Tin TRỄ: 5% sự kiện (không hỏng) được giao lại thêm một lần ở cuối luồng. Thay chỗ của một "dup" hoặc nối đủ n.
  const lateIdx = out.map((e, i) => (e.role !== "bad" && r.bool(0.05) ? i : -1)).filter((i) => i >= 0);
  const shuffled = g.shuffle(out, r);
  for (let j = 0; j < lateIdx.length && j < shuffled.length; j++) {
    const src = out[lateIdx[j]!]!;
    // thay một phần tử NGẪU NHIÊN là bản "dup" (nếu có) bằng bản giao muộn của src; nếu không có dup thì bỏ qua
    const slot = shuffled.findIndex((e, i) => i > shuffled.length / 2 && e.role === "dup");
    if (slot < 0) break;
    shuffled.splice(slot, 1);
    shuffled.push({ input: { ...src.input }, label: src.label, role: "late" });
  }
  counts.first = counts.copy = counts.twin = counts.dup = counts.late = counts.bad = 0;
  for (const e of shuffled) counts[e.role]++;
  logicals = new Set(shuffled.filter((e) => e.role !== "bad").map((e) => e.label)).size;
  return { events: shuffled, logicals, counts };
}

/** Ngẫu nhiên có hạt giống cho test ngoài bộ sinh. */
export const rngOf = (seed: number): Rng => makeRng(seed);
