// M11 / 15.1 Fuzz — trình phân tích iCal (src/core/ical.ts): parseIcs + expand + parseRule/parseDateVal/parseContentLine/unfoldLines.
// Bổ sung cho tests/calendar/** (ical*.test.ts, rrule.test.ts, tz.test.ts: ca viết tay + vài biến dị): đây là
//   • bộ sinh RRULE/DTSTART/TZID/VTIMEZONE ngẫu nhiên ở quy mô lớn (kể cả giá trị cực đoan/sai cú pháp/lặp bộ phận);
//   • biến dị cấu trúc từ các tệp mẫu thật (xóa/nhân đôi/hoán dòng, cắt cụt tại byte bất kỳ, gập dòng ở vị trí bất kỳ, CRLF/LF/CR, NUL, BEGIN/END lệch);
//   • TÍNH CHẤT BIẾN ĐỔI: kết quả KHÔNG đổi khi đổi kiểu xuống dòng hay gập dòng tại vị trí bất kỳ; cửa sổ lớn hơn ⊇ cửa sổ con; COUNT bị chặn;
//   • đầu vào ~1 MB (nhiều sự kiện, một dòng khổng lồ, dòng gập 1 MB, BEGIN không đóng, EXDATE/ATTENDEE/VALARM khổng lồ, mọi sự kiện COUNT vô hạn…);
//   • HẠN THỜI GIAN mỗi ca (phát hiện treo/ReDoS/độ phức tạp bậc hai); quét rò bí mật (token giả sinh lúc chạy) ra console.
// Hạt giống: QA_SEED (mặc định cố định); QA_RUNS nhân quy mô.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expand, expandRule, parseContentLine, parseDateVal, parseDuration, parseIcs, parseRule, unfoldLines, windowsZoneToIana, isPhysicalLocation, type Occurrence } from "../../../src/core/ical";
import { forAll, type Gen } from "../_pbt";
import { capture, fakeSecrets, HOSTILE, leakedAny, makeRng, scale, SEED, TimeBudget, type Rng } from "./_lib";

/** QA_ONE=1: chạy đúng 1 ca (dùng để tái hiện một ca lỗi: QA_SEED=<hạt in ra trừ độ lệch của test> QA_ONE=1). */
// Mặc định chạy ~1/5 quy mô để cả bộ test ngắn hơn ~60 s (vòng lặp đồng bộ dài làm worker vitest quá hạn RPC "onTaskUpdate" khi cả bộ chạy song song).
// Muốn quét đủ: QA_RUNS=500 (hoặc cao hơn) npm run test:fuzz → hệ số ×5.
const N = (n: number): number => (process.env.QA_ONE ? 1 : Math.max(1, Math.round(n * (process.env.QA_RUNS ? scale() : 0.2))));
const DAY = 86_400_000;
const Z = (s: string): number => Date.parse(s);
const W0 = Z("2026-12-01T00:00:00Z"), W1 = Z("2027-01-01T00:00:00Z");
const CAP = 100_000;

// ───────────────────────── tệp mẫu thật ─────────────────────────
const fxDir = join(__dirname, "../../calendar/fixtures");
const SEEDS: Array<[string, string]> = [
  ...readdirSync(fxDir).filter((f) => f.endsWith(".ics")).map((f): [string, string] => [f, readFileSync(join(fxDir, f), "utf8")]),
  ...readdirSync(join(fxDir, "m3")).filter((f) => f.endsWith(".ics")).map((f): [string, string] => ["m3/" + f, readFileSync(join(fxDir, "m3", f), "utf8")]),
];

// ───────────────────────── bộ sinh ─────────────────────────
const TZIDS = ["Asia/Ho_Chi_Minh", "Europe/Paris", "America/New_York", "UTC", "Etc/GMT-14", "Etc/GMT+12", "GMT", "Foo/Bar", "", " ", "../../etc/passwd", "/mozilla.org/20050126_1/Europe/Paris", "/foo/bar/Asia/Tokyo", "(UTC+07:00) Bangkok, Hanoi, Jakarta", "SE Asia Standard Time", "Customized Time Zone",
  "GMT+7", "UTC+07:00", "\"Asia/Tokyo\"", "Asia/Tokyo\u0000", "\u202eAsia/Tokyo", "Tökyö", "a".repeat(5000), "A/".repeat(2000), "X-CUSTOM", "Pacific Standard Time", "W. Europe Standard Time", "Etc/Unknown", "US/Pacific-New", "posixrules", "localtime", "EST5EDT", "Asia/Kathmandu", "Australia/Lord_Howe", "Pacific/Apia", "Antarctica/Troll"];
const DT_VALUES = ["20261215T090000", "20261215T090000Z", "20261215", "19700101T000000Z", "00010101T000000Z", "99991231T235959Z", "20240229T120000", "20250229T120000", "20261215T240000", "20261215T236000", "20261215T095960", "20261331T000000", "20260000T000000", "2026-12-15T09:00:00", "20261215t090000z", "20261215T09", "", "garbage", "20261215T090000ZZ", "２０２６１２１５", "20261215T090000+0700", "20260101T000000", "20261025T023000", "20260329T023000", "20261101T013000", "00000101", "99999999", "20261215T0900"];
function pickDt(r: Rng): string { return r.pick(DT_VALUES); }
function dtLine(r: Rng, name: string): string {
  const k = r.int(0, 5);
  const v = pickDt(r);
  if (k === 0) return `${name};TZID=${r.pick(TZIDS)}:${v}`;
  if (k === 1) return `${name};VALUE=DATE:${v.slice(0, 8)}`;
  if (k === 2) return `${name}:${v}`;
  if (k === 3) return `${name};TZID="${r.pick(TZIDS)}";X-A=b:${v}`;
  if (k === 4) return `${name};VALUE=${r.pick(["DATE-TIME", "DATE", "PERIOD", "x", ""])};TZID=${r.pick(TZIDS)}:${v}`;
  return `${name}:${v}`;
}
const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU", "1MO", "-1SU", "2TU", "53MO", "-53FR", "0MO", "+3WE", "99XX", "MON", "mo", "", "1", "5", "-1", "MO,TU,WE,TH,FR", "MO,MO,MO", "SU,SA"];
const NUM = ["0", "1", "-1", "2", "7", "12", "13", "28", "29", "30", "31", "32", "-31", "-32", "53", "54", "-53", "365", "366", "367", "-366", "1000", "99999", "1e9", "x", "", " 3", "3 ", "+3", "0x10", "1.5", "NaN", "Infinity", "-0", "999999999999", "2147483648"];
function rrule(r: Rng): string {
  const parts: string[] = [];
  const add = (k: string, v: string): void => { parts.push(`${k}=${v}`); };
  const freq = r.pick(["DAILY", "WEEKLY", "MONTHLY", "YEARLY", "DAILY", "WEEKLY", "MONTHLY", "YEARLY", "HOURLY", "MINUTELY", "SECONDLY", "daily", "", "FOO", "DAILY,WEEKLY", "YEARLY "]);
  if (r.bool(0.95)) add("FREQ", freq);
  if (r.bool(0.5)) add("INTERVAL", r.pick(NUM));
  if (r.bool(0.5)) add("COUNT", r.pick([...NUM, "10", "5", "100", "1000", "100000", "1000000", "999999999"]));
  if (r.bool(0.35)) add("UNTIL", r.pick(DT_VALUES));
  if (r.bool(0.5)) add("BYDAY", r.bool(0.7) ? r.pick(BYDAY) : Array.from({ length: r.int(1, 12) }, () => r.pick(BYDAY)).join(","));
  if (r.bool(0.35)) add("BYMONTHDAY", Array.from({ length: r.int(1, 6) }, () => r.pick(NUM)).join(","));
  if (r.bool(0.3)) add("BYMONTH", Array.from({ length: r.int(1, 6) }, () => r.pick(NUM)).join(","));
  if (r.bool(0.25)) add("BYSETPOS", Array.from({ length: r.int(1, 4) }, () => r.pick(NUM)).join(","));
  if (r.bool(0.15)) add("BYWEEKNO", Array.from({ length: r.int(1, 4) }, () => r.pick(NUM)).join(","));
  if (r.bool(0.15)) add("BYYEARDAY", Array.from({ length: r.int(1, 4) }, () => r.pick(NUM)).join(","));
  if (r.bool(0.2)) add("WKST", r.pick(["MO", "SU", "SA", "XX", "", "mo"]));
  if (r.bool(0.08)) add(r.pick(["BYHOUR", "BYMINUTE", "BYSECOND"]), r.pick(NUM));
  if (r.bool(0.08)) add(r.pick(["X-FOO", "", "FREQ", "INTERVAL", "COUNT"]), r.pick(NUM)); // lặp bộ phận
  if (r.bool(0.04)) parts.push(r.pick(["", ";", "FREQ", "=", "==", "=DAILY", "FREQ==DAILY"]));
  if (r.bool(0.03)) for (let i = 0; i < 400; i++) parts.push(`BYMONTHDAY=${(i % 31) + 1}`);
  return parts.join(r.bool(0.95) ? ";" : r.pick([",", ";;", "; ", "\n", ""]));
}
function vtimezone(r: Rng, id: string): string[] {
  const out = ["BEGIN:VTIMEZONE"];
  if (r.bool(0.95)) out.push(`TZID:${id}`);
  const off = (): string => r.pick(["+0700", "-0500", "+0000", "+9999", "-9999", "abc", "", "+07", "+0700 ", "07:00", "+070000", "+2500", "-1200", "+1400", "+0530", "+0545", "0700", "+00:00"]);
  for (let i = r.int(0, r.bool(0.1) ? 300 : 4); i > 0; i--) {
    const kind = r.pick(["STANDARD", "DAYLIGHT", "STANDARD", "DAYLIGHT", "OTHER"]);
    out.push(`BEGIN:${kind}`);
    if (r.bool(0.9)) out.push(`DTSTART:${r.pick(DT_VALUES)}`);
    if (r.bool(0.9)) out.push(`TZOFFSETFROM:${off()}`);
    if (r.bool(0.9)) out.push(`TZOFFSETTO:${off()}`);
    if (r.bool(0.6)) out.push(`RRULE:${r.bool(0.6) ? `FREQ=YEARLY;BYMONTH=${r.int(1, 12)};BYDAY=${r.pick(["1SU", "-1SU", "2SU", "SU", "MO"])}${r.bool(0.3) ? ";UNTIL=" + r.pick(DT_VALUES) : ""}` : rrule(r)}`);
    if (r.bool(0.2)) out.push(`RDATE:${Array.from({ length: r.int(1, 5) }, () => r.pick(DT_VALUES)).join(",")}`);
    if (r.bool(0.1)) out.push("TZNAME:" + HOSTILE[r.int(0, HOSTILE.length - 1)]);
    out.push(r.bool(0.92) ? `END:${kind}` : r.pick(["END:VTIMEZONE", "END:STANDARD", "", "END:VEVENT"]));
  }
  out.push(r.bool(0.95) ? "END:VTIMEZONE" : r.pick(["", "END:VEVENT", "END:VCALENDAR"]));
  return out;
}
function vevent(r: Rng, S: ReturnType<typeof fakeSecrets>, uid: string, tzs: string[]): string[] {
  const l = ["BEGIN:VEVENT"];
  if (r.bool(0.93)) l.push(`UID:${uid}`);
  if (r.bool(0.97)) l.push(dtLine(r, "DTSTART"));
  if (r.bool(0.5)) l.push(dtLine(r, "DTEND"));
  if (r.bool(0.15)) l.push(`DURATION:${r.pick(["PT1H", "P1D", "P1W", "PT0S", "-PT1H", "P", "PT", "P999999999D", "PT99999999999H", "P1DT2H3M4S", "PT1H30M", "p1d", "1H", "P-1D", "P1Y"])}`);
  if (r.bool(0.65)) l.push(`RRULE:${rrule(r)}`);
  if (r.bool(0.3)) l.push(`${r.pick(["EXDATE", "RDATE"])}${r.bool(0.4) ? ";TZID=" + r.pick(TZIDS) : ""}${r.bool(0.2) ? ";VALUE=DATE" : ""}:${Array.from({ length: r.int(1, r.bool(0.1) ? 800 : 6) }, () => pickDt(r)).join(",")}`);
  if (r.bool(0.15)) l.push(`RECURRENCE-ID${r.bool(0.4) ? ";RANGE=THISANDFUTURE" : ""}${r.bool(0.4) ? ";TZID=" + r.pick(TZIDS) : ""}:${pickDt(r)}`);
  l.push(`SUMMARY:${r.pick(["Họp", "x".repeat(r.int(0, 700)), "Có \\n dòng\\, dấu \\; và \\\\", HOSTILE[r.int(0, HOSTILE.length - 1)]!, S.sk, "\\", "\\x\\"])}`);
  if (r.bool(0.4)) l.push(`LOCATION:${r.pick(["", "Phòng 3", "Microsoft Teams Meeting", "https://teams.microsoft.com/l/meetup-join/abc", "Zoom Meeting", "microsoft teams" + " ".repeat(r.int(0, 3000)) + "x", "a".repeat(2500), "https://" + "a.".repeat(1500), "tel:+84123", HOSTILE[r.int(0, 20)]!])}`);
  if (r.bool(0.2)) l.push(`DESCRIPTION:${r.pick(["Link: https://meet.google.com/abc-defg-hij", "z".repeat(r.int(0, 25_000)), "https://zoom.us/j/12345 " + "https://".repeat(500), `khóa ${S.sk}`, "\\n\\n"])}`);
  if (r.bool(0.2)) l.push(`STATUS:${r.pick(["CONFIRMED", "TENTATIVE", "CANCELLED", "x", ""])}`);
  if (r.bool(0.2)) l.push(`PRIORITY:${r.pick(["0", "1", "5", "9", "10", "-1", "x", "1.5"])}`);
  if (r.bool(0.2)) l.push(`ATTENDEE;CN=${r.pick(["A", "\"B, C\"", ""])}:mailto:${r.pick(["a@x.com", "", HOSTILE[r.int(0, 30)]!, S.aws + "@x.com"])}`);
  if (r.bool(0.2)) for (let i = r.int(1, r.bool(0.1) ? 300 : 3); i > 0; i--) l.push("BEGIN:VALARM", `ACTION:${r.pick(["DISPLAY", "AUDIO", "NONE", "x"])}`, `TRIGGER${r.bool(0.2) ? ";VALUE=DATE-TIME" : r.bool(0.2) ? ";RELATED=END" : ""}:${r.pick(["-PT15M", "PT0S", "-P1D", "PT5M", "P999999D", "-PT99999999H", "20261215T080000Z", "x", "", "-P", "+PT5M"])}`, r.bool(0.9) ? "END:VALARM" : "END:VEVENT");
  if (r.bool(0.08) && tzs.length) l.push(`X-GOOGLE-CONFERENCE:${r.pick(["https://meet.google.com/a-b-c", "javascript:alert(1)", "https://" + "x".repeat(3000)])}`);
  l.push(r.bool(0.94) ? "END:VEVENT" : r.pick(["", "END:VCALENDAR", "BEGIN:VEVENT", "END:VALARM"]));
  return l;
}
function randomIcs(r: Rng, S: ReturnType<typeof fakeSecrets>): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//qa//fuzz//EN"];
  if (r.bool(0.3)) lines.push(`X-WR-CALNAME:${r.pick(["Lịch", "x".repeat(r.int(0, 500)), HOSTILE[r.int(0, 40)]!, S.sk])}`);
  const tzs: string[] = [];
  for (let i = r.int(0, 3); i > 0; i--) { const id = r.pick(TZIDS.slice(0, 20)); tzs.push(id); lines.push(...vtimezone(r, id)); }
  const uids = ["u1", "u2", "u3", "", "u1"];
  for (let i = r.int(1, r.bool(0.1) ? 60 : 6); i > 0; i--) lines.push(...vevent(r, S, r.pick(uids), tzs));
  if (r.bool(0.95)) lines.push("END:VCALENDAR");
  return lines.join(r.pick(["\r\n", "\r\n", "\n", "\r", "\r\n\r\n", "\n\r"]));
}

// ───────────────────────── kiểm bất biến chung ─────────────────────────
function checkOcc(list: Occurrence[], from: number, to: number, cap = CAP): void {
  if (!Array.isArray(list)) throw new Error("expand không trả mảng");
  if (list.length > cap) throw new Error(`vượt trần ${cap}: ${list.length}`);
  let prev = -Infinity;
  const seen = new Set<string>();
  for (const o of list) {
    if (!Number.isFinite(o.start) || !Number.isFinite(o.end)) throw new Error("thời điểm không hữu hạn");
    if (o.end < o.start) throw new Error(`end < start: ${o.start}..${o.end}`);
    if (!(o.start < to)) throw new Error("start ≥ to");
    if (!(o.end > from || (o.end === o.start && o.start >= from))) throw new Error("ngoài cửa sổ");
    if (o.start < prev) throw new Error("không sắp theo start");
    prev = o.start;
    const k = `${o.uid}|${o.start}`;
    if (seen.has(k)) throw new Error("trùng (uid,start)");
    seen.add(k);
    if (typeof o.title !== "string" || o.title.length > 500 || o.location.length > 2000 || o.description.length > 20_000 || o.url.length > 2000 || o.conference.length > 2000) throw new Error("chuỗi quá dài");
    if (o.alarms.length > 50 || o.alarms.some((m, i) => !Number.isInteger(m) || m < 0 || m > 525_600 || (i > 0 && m <= o.alarms[i - 1]!))) throw new Error(`alarms sai: ${JSON.stringify(o.alarms.slice(0, 5))}`);
    if (!Number.isInteger(o.attendees) || o.attendees < 0 || o.attendees > 5000) throw new Error("attendees sai");
    if (typeof o.allDay !== "boolean" || typeof o.busy !== "boolean") throw new Error("cờ không phải boolean");
  }
}
const sig = (l: Occurrence[]): string => JSON.stringify(l.map((o) => [o.uid, o.start, o.end, o.title, o.allDay, o.alarms, o.attendees, o.busy]));
const run = (text: string, from = W0, to = W1, zone = "UTC"): Occurrence[] => expand(parseIcs(text), from, to, { localZone: zone });

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe(`fuzz iCal — ngẫu nhiên có cấu trúc (QA_SEED=${SEED})`, () => {
  it("lịch ngẫu nhiên (RRULE/TZID/VTIMEZONE/DTSTART cực đoan, lặp bộ phận, CRLF/LF/CR lẫn): không ném, tất định, bất biến của kết quả, mỗi ca ≤ hạn; không rò bí mật ra console", async () => {
    const budget = new TimeBudget(3000, "lịch ngẫu nhiên");
    const cap = capture();
    let events = 0, occs = 0, nonEmpty = 0;
    const wins: Array<[number, number]> = [[W0, W1], [Z("1990-01-01T00:00:00Z"), Z("2100-01-01T00:00:00Z")], [Z("2026-12-15T00:00:00Z"), Z("2026-12-15T00:00:01Z")], [Z("0001-01-01T00:00:00Z"), Z("9999-12-31T00:00:00Z")], [Z("2026-03-25T00:00:00Z"), Z("2026-04-05T00:00:00Z")], [Z("2026-10-20T00:00:00Z"), Z("2026-11-05T00:00:00Z")]];
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const S = fakeSecrets(r);
      const text = randomIcs(r, S);
      const [from, to] = r.pick(wins);
      const zone = r.pick(["UTC", "Asia/Ho_Chi_Minh", "America/New_York", "Foo/Bar", "", "Pacific/Apia", "Australia/Lord_Howe"]);
      const res = budget.run(() => `#${n} ${JSON.stringify(text.slice(0, 300))}`, () => { const cal = parseIcs(text); events += cal.events.length; return expand(cal, from, to, { localZone: zone }); });
      checkOcc(res, from, to);
      occs += res.length; if (res.length) nonEmpty++;
      // Tất định: phân tích lại cho đúng cùng kết quả.
      if (sig(expand(parseIcs(text), from, to, { localZone: zone })) !== sig(res)) throw new Error("không tất định");
      // Trần maxOccurrences được tôn trọng.
      const small = expand(parseIcs(text), from, to, { localZone: zone, maxOccurrences: 7 });
      if (small.length > 7) throw new Error(`maxOccurrences=7 nhưng ${small.length}`);
    }, { runs: N(2500), seed: SEED, name: "iCal ngẫu nhiên" });
    cap.stop();
    expect(cap.uncaught).toEqual([]);
    expect(leakedAny(cap.text(), fakeSecrets(makeRng(SEED)).all)).toEqual([]);
    expect(cap.text(), "parser không được in gì ra console").toBe("");
    expect(events).toBeGreaterThan(N(2000) * 0.8);
    expect(nonEmpty, "phải có nhiều ca cho ra lần xuất hiện").toBeGreaterThan(N(300) * 0.8);
    console.log(`[fuzz-ical] ${budget.summary()}; ${events} VEVENT đã phân tích, ${occs} lần xuất hiện, ${nonEmpty} lịch không rỗng`);
  }, 600_000);

  it("RRULE đơn lẻ 6.000 ca: parseRule không ném; expand với DTSTART/cửa sổ cực đoan luôn hữu hạn trong trần, nhanh; COUNT=n cho ≤ n+RDATE lần trên cửa sổ bao trùm", async () => {
    const budget = new TimeBudget(2500, "RRULE");
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const rule = rrule(r);
      budget.run(rule.slice(0, 80), () => parseRule(rule));
      const start = r.pick(["20261215T090000Z", "19700101T000000Z", "00010101T000000Z", "99981231T235959Z", "20240229T120000Z", "20261231T235959Z", "20260101T000000Z"]);
      const tz = r.bool() ? `;TZID=${r.pick(TZIDS.slice(0, 12))}` : "";
      const text = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART${tz}:${tz ? start.replace("Z", "") : start}\r\nRRULE:${rule}\r\nSUMMARY:r\r\nEND:VEVENT\r\nEND:VCALENDAR`;
      const [from, to] = r.pick([[W0, W1], [Z("1900-01-01T00:00:00Z"), Z("2200-01-01T00:00:00Z")], [Z("2026-12-31T23:00:00Z"), Z("2027-01-01T01:00:00Z")]] as Array<[number, number]>);
      const res = budget.run(() => `${start} ${rule.slice(0, 120)}`, () => run(text, from, to));
      checkOcc(res, from, to);
      const counts = [...rule.matchAll(/(?:^|;)COUNT=(\d{1,7})(?=;|$)/g)];
      if (counts.length === 1 && Number(counts[0]![1]) >= 1 && res.length > Number(counts[0]![1])) throw new Error(`COUNT=${counts[0]![1]} nhưng ra ${res.length} lần: ${rule.slice(0, 120)}`);
    }, { runs: N(6000), seed: SEED + 1, name: "RRULE" });
    console.log(`[fuzz-ical] ${budget.summary()}`);
  }, 300_000);

  it("hàm thấp tầng không ném với chuỗi thù địch: parseContentLine/parseDateVal/parseDuration/unfoldLines/windowsZoneToIana/isPhysicalLocation; kết quả nhất quán", async () => {
    const budget = new TimeBudget(60, "hàm thấp tầng");
    const g: Gen<string> = { gen: (r, size) => { let s = ""; for (let i = r.int(0, Math.min(200, size * 6 + 2)); i > 0; i--) s += r.bool(0.3) ? r.pick(HOSTILE) : r.pick([";", ":", "=", ",", "\"", "\\", "\r", "\n", " ", "\t", "P", "T", "W", "D", "H", "M", "S", "Z", "0", "1", "9", "+", "-", "A", "TZID", "VALUE", "DATE"]); return s; }, shrink: (v) => (v.length ? [v.slice(0, v.length >> 1), v.slice(1)] : []) };
    await forAll(g, (s) => {
      budget.run(() => JSON.stringify(s).slice(0, 100), () => {
        const cl = parseContentLine(s);
        if (cl && (typeof cl.name !== "string" || cl.name !== cl.name.toUpperCase() || typeof cl.value !== "string")) throw new Error("ContentLine sai");
        const d = parseDateVal(s, { TZID: "UTC" });
        if (d) {
          if (d.kind === "utc" ? !Number.isFinite(d.ms) : !Number.isFinite(d.wall)) throw new Error("DateVal không hữu hạn");
          if (d.kind === "date" && d.wall % DAY !== 0) throw new Error("date không tròn ngày");
        }
        const du = parseDuration(s);
        if (du !== undefined && !Number.isFinite(du)) throw new Error("duration không hữu hạn");
        const u = unfoldLines(s);
        if (u.some((x) => x.length === 0 || /[\r\n]/.test(x))) throw new Error("unfoldLines trả dòng rỗng/chứa xuống dòng");
        windowsZoneToIana(s);
        isPhysicalLocation(s);
        parseRule(s);
      });
    }, { runs: N(8000), seed: SEED + 2, name: "hàm thấp tầng" });
    console.log(`[fuzz-ical] ${budget.summary()}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz iCal — biến dị cấu trúc từ tệp mẫu thật + tính chất biến đổi", () => {
  const lineEnd = (t: string, to: string): string => t.replace(/\r\n|\n|\r/g, to);

  it("biến dị dòng (xóa/nhân đôi/hoán/cắt cụt tại byte/chèn NUL/BEGIN-END lệch/dòng khổng lồ): không ném, bất biến kết quả, ≤ hạn", async () => {
    const budget = new TimeBudget(2000, "biến dị mẫu");
    expect(SEEDS.length).toBeGreaterThanOrEqual(7);
    let changed = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const [name, base] = r.pick(SEEDS);
      let lines = base.split(/\r\n|\n/);
      for (let i = r.int(1, 5); i > 0; i--) {
        const k = r.int(0, 9), p = r.int(0, Math.max(0, lines.length - 1));
        if (k === 0) lines.splice(p, 1);
        else if (k === 1) lines.splice(p, 0, lines[p] ?? "");
        else if (k === 2) { const q = r.int(0, lines.length - 1); [lines[p], lines[q]] = [lines[q]!, lines[p]!]; }
        else if (k === 3) lines.splice(p, 0, r.pick(["BEGIN:VEVENT", "END:VEVENT", "BEGIN:VCALENDAR", "END:VCALENDAR", "BEGIN:VTIMEZONE", "END:VTIMEZONE", "BEGIN:VALARM", "END:VALARM", "BEGIN:", "END:", "BEGIN:X", "END:STANDARD", "BEGIN:DAYLIGHT"]));
        else if (k === 4) lines[p] = (lines[p] ?? "").slice(0, r.int(0, (lines[p] ?? "").length));
        else if (k === 5) lines[p] = (lines[p] ?? "") + r.pick(HOSTILE);
        else if (k === 6) lines.splice(p, 0, "RRULE:" + rrule(r));
        else if (k === 7) lines.splice(p, 0, dtLine(r, r.pick(["DTSTART", "DTEND", "RECURRENCE-ID", "EXDATE"])));
        else if (k === 8) lines.splice(p, 0, "X-LONG:" + "y".repeat(r.int(1000, 60_000)));
        else lines[p] = (lines[p] ?? "").replace(/:/, r.pick([";", "", "::", ";:"]));
      }
      let text = lines.join(r.pick(["\r\n", "\n", "\r"]));
      if (r.bool(0.25)) text = text.slice(0, r.int(0, text.length)); // cắt cụt tại byte bất kỳ
      if (r.bool(0.1)) text = "\uFEFF" + text;
      if (r.bool(0.1)) { const p = r.int(0, text.length); text = text.slice(0, p) + "\u0000" + text.slice(p); }
      const [from, to] = r.bool(0.7) ? [W0, W1] : [Z("2000-01-01T00:00:00Z"), Z("2030-01-01T00:00:00Z")];
      const res = budget.run(() => `${name} #${n}`, () => run(text, from, to, "Asia/Ho_Chi_Minh"));
      checkOcc(res, from, to);
      if (sig(res) !== sig(run(text, from, to, "Asia/Ho_Chi_Minh"))) throw new Error("không tất định");
      if (sig(res) !== sig(run(base.replace(/\r\n|\n|\r/g, "\r\n"), from, to, "Asia/Ho_Chi_Minh"))) changed++;
    }, { runs: N(3000), seed: SEED + 3, name: "biến dị mẫu" });
    expect(changed, "biến dị phải thật sự làm đổi kết quả (kiểm không rỗng)").toBeGreaterThan(N(300) * 0.8);
    console.log(`[fuzz-ical] ${budget.summary()}`);
  }, 300_000);

  it("TÍNH CHẤT: đổi kiểu xuống dòng (CRLF/LF/CR) và gập dòng ở vị trí BẤT KỲ (không phải đầu dòng) không đổi kết quả", async () => {
    const budget = new TimeBudget(800, "biến đổi xuống dòng/gập");
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const [name, base] = r.pick(SEEDS);
      const canon = lineEnd(base, "\r\n").replace(/\r\n[ \t]/g, ""); // bỏ gập sẵn có để tự gập lại
      const ref = budget.run(() => name, () => run(canon));
      for (const eol of ["\n", "\r", "\r\n"]) if (sig(run(lineEnd(canon, eol))) !== sig(ref)) throw new Error(`${name}: kết quả đổi khi dùng EOL ${JSON.stringify(eol)}`);
      const ls = canon.split("\r\n");
      // Mỗi chỗ gập thêm đúng MỘT ký tự trắng đầu dòng tiếp nối (bị bỏ khi gỡ gập) → kết quả phải y hệt.
      // Vị trí gập chọn trên dòng GỐC (giảm dần để không chèn vào giữa dấu gập đã thêm).
      const folded1 = ls.map((l) => { let s = l; const ps = l.length > 2 ? Array.from({ length: r.int(0, 3) }, () => r.int(1, l.length - 1)).sort((x, y) => y - x) : []; for (const p of ps) s = s.slice(0, p) + r.pick(["\r\n ", "\n ", "\r ", "\r\n\t"]) + s.slice(p); return s; }).join("\r\n");
      if (sig(run(folded1)) !== sig(ref)) throw new Error(`${name}: kết quả đổi khi gập dòng`);
    }, { runs: N(1500), seed: SEED + 4, name: "biến đổi xuống dòng/gập" });
    console.log(`[fuzz-ical] ${budget.summary()}`);
  }, 300_000);

  it("TÍNH CHẤT: cửa sổ lớn hơn ⊇ cửa sổ con (cùng uid+start+end); chia đôi cửa sổ không làm mất lần nào (RRULE ngẫu nhiên, không chạm trần)", async () => {
    const budget = new TimeBudget(2500, "đơn điệu theo cửa sổ");
    let checked = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const S = fakeSecrets(r);
      const text = randomIcs(r, S);
      const a = Z("2026-06-01T00:00:00Z") + r.int(0, 200) * DAY, len = r.int(1, 60) * DAY;
      const b = a + len, c = b + r.int(1, 60) * DAY, big0 = a - r.int(0, 100) * DAY, big1 = c + r.int(0, 100) * DAY;
      const zone = r.pick(["UTC", "Asia/Ho_Chi_Minh", "America/New_York"]);
      // Danh tính = uid+start (đúng khóa bỏ trùng của expand): hai VEVENT trùng UID/giờ bắt đầu mà khác DTEND (lịch hỏng) thì
      // bản nào thắng tùy cửa sổ — đã thu gọn bằng ddmin, đó là hành vi cố ý của expand, không phải lỗi.
      const key = (o: Occurrence): string => `${o.uid}|${o.start}`;
      const cal = parseIcs(text);
      const small = budget.run(`#${n}`, () => expand(cal, a, b, { localZone: zone }));
      const big = expand(cal, big0, big1, { localZone: zone });
      if (small.length >= CAP || big.length >= CAP) return;
      // Trần MAX_PER_EVENT (10.000 lần/chuỗi, cắt từ lần sớm nhất có đuôi nằm trong cửa sổ) phụ thuộc cửa sổ theo thiết kế
      // (ddmin: DTSTART:00000101 + DTEND 2026 → sự kiện dài ~2.000 năm, mỗi tuần một lần) → bỏ ca có chuỗi chạm trần.
      const perUid = new Map<string, number>();
      for (const o of [...small, ...big]) perUid.set(o.uid, (perUid.get(o.uid) ?? 0) + 1);
      if ([...perUid.values()].some((v) => v >= 9_000)) return;
      const bigSet = new Set(big.map(key));
      for (const o of small) if (!bigSet.has(key(o))) throw new Error(`lần ${key(o)} có ở cửa sổ con mà mất ở cửa sổ lớn (#${n}) cửa sổ con [${a},${b}) zone=${zone} ${JSON.stringify(text.slice(0, 3000))}`);
      const left = expand(cal, a, b, { localZone: zone }), right = expand(cal, b, c, { localZone: zone }), whole = new Set(expand(cal, a, c, { localZone: zone }).map(key));
      for (const o of [...left, ...right]) if (!whole.has(key(o))) throw new Error(`lần ${key(o)} có ở nửa cửa sổ mà mất ở cửa sổ gộp (#${n}) nửa [${a},${b}) [${b},${c}) zone=${zone} ${JSON.stringify(text.slice(0, 3000))}`);
      checked += small.length;
    }, { runs: N(1500), seed: SEED + 5, name: "đơn điệu theo cửa sổ" });
    expect(checked, "phải có đủ lần xuất hiện để phép kiểm có nghĩa").toBeGreaterThan(N(200) * 0.8);
    console.log(`[fuzz-ical] ${budget.summary()}; ${checked} lần xuất hiện được đối chiếu`);
  }, 300_000);

  it("cửa sổ/tham số cực đoan: NaN/Infinity/đảo ngược/âm/8.64e15/maxOccurrences 0,-1,NaN,Infinity/localZone rác → trả mảng, không ném", () => {
    const text = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261215T090000Z\r\nRRULE:FREQ=DAILY\r\nSUMMARY:x\r\nEND:VEVENT\r\nEND:VCALENDAR`;
    const cal = parseIcs(text);
    const nums = [NaN, Infinity, -Infinity, 0, -1, 1, 8.64e15, -8.64e15, 1e20, W0, W1];
    const t = new TimeBudget(800, "cửa sổ cực đoan");
    for (const f of nums) for (const to of nums) for (const m of [undefined, 0, -1, NaN, Infinity, 1, 5, 1e9]) for (const z of [undefined, "", "Foo/Bar", "\u0000", "UTC", "Asia/Tokyo"]) {
      const res = t.run(`from=${f} to=${to} max=${String(m)} zone=${JSON.stringify(z)}`, () => expand(cal, f, to, { ...(m !== undefined ? { maxOccurrences: m } : {}), ...(z !== undefined ? { localZone: z } : {}) }));
      expect(Array.isArray(res)).toBe(true);
      expect(res.length).toBeLessThanOrEqual(CAP);
    }
    console.log(`[fuzz-ical] ${t.summary()}`);
  }, 300_000);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz iCal — đầu vào ~1 MB và độ phức tạp (treo/ReDoS/bậc hai)", () => {
  const MB = 1_000_000;
  const wrap = (body: string): string => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}\r\nEND:VCALENDAR\r\n`;
  const ev = (...l: string[]): string => ["BEGIN:VEVENT", ...l, "END:VEVENT"].join("\r\n");

  it("1 MB nhiều hình dạng: mỗi ca ≤ hạn, kết quả hợp lệ, không ném", () => {
    const budget = new TimeBudget(6000, "1 MB");
    const rep = (s: string, bytes: number): string => s.repeat(Math.ceil(bytes / s.length));
    const simple = (i: number): string => ev(`UID:e${i}`, `DTSTART:2026121${i % 10}T0${i % 10}0000Z`, `SUMMARY:Sự kiện ${i}`);
    const fold = (s: string): string => s.replace(/(.{75})/g, "$1\r\n ");
    const shapes: Array<[string, string]> = [
      ["8.000 sự kiện đơn", wrap(Array.from({ length: 8000 }, (_, i) => simple(i)).join("\r\n"))],
      ["1 dòng SUMMARY 1 MB", wrap(ev("UID:a", "DTSTART:20261215T090000Z", "SUMMARY:" + "x".repeat(MB)))],
      ["dòng gập 1 MB (13k mảnh)", wrap(ev("UID:a", "DTSTART:20261215T090000Z", "SUMMARY:" + fold("y".repeat(MB))))],
      ["1 MB BEGIN:VEVENT không đóng", rep("BEGIN:VEVENT\r\n", MB)],
      ["1 MB BEGIN lồng khác nhau", rep("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nBEGIN:VALARM\r\n", MB)],
      ["1 MB END:VEVENT thừa", rep("END:VEVENT\r\n", MB)],
      ["EXDATE 1 MB", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RRULE:FREQ=DAILY", "EXDATE:" + rep("20261205T090000Z,", MB)))],
      ["RDATE 1 MB", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RDATE:" + rep("20261205T090000Z,", MB)))],
      ["ATTENDEE 1 MB", wrap(ev("UID:a", "DTSTART:20261215T090000Z", rep("ATTENDEE:mailto:a@x.com\r\n", MB).trim()))],
      ["ATTENDEE khác nhau 20k", wrap(ev("UID:a", "DTSTART:20261215T090000Z", ...Array.from({ length: 20_000 }, (_, i) => `ATTENDEE:mailto:u${i}@example.com`)))],
      ["VALARM 5.000", wrap(ev("UID:a", "DTSTART:20261215T090000Z", ...Array.from({ length: 5000 }, (_, i) => `BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT${i}M\r\nEND:VALARM`)))],
      ["1 MB dòng trống", rep("\r\n", MB)],
      ["1 MB chỉ CR", rep("\r", MB)],
      ["1 MB NUL", "\u0000".repeat(MB)],
      ["1 MB dấu ;", wrap(ev("UID:a", "DTSTART:20261215T090000Z", "X-A" + ";".repeat(MB) + ":v"))],
      ["1 MB dấu =", wrap(ev("UID:a", "DTSTART:20261215T090000Z", "X-A;B" + "=".repeat(MB) + ":v"))],
      ["1 MB ngoặc kép lệch", wrap(ev("UID:a", "DTSTART:20261215T090000Z", "X-A;B=\"" + "a,".repeat(MB / 2) + ":v"))],
      ["1 MB tham số", wrap(ev("UID:a", "DTSTART;" + "A=b;".repeat(MB / 4) + ":20261215T090000Z"))],
      ["RRULE 1 MB BYMONTHDAY", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RRULE:FREQ=MONTHLY;BYMONTHDAY=" + rep("1,2,3,4,5,6,7,8,9,10,", MB)))],
      ["RRULE 1 MB BYDAY", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RRULE:FREQ=WEEKLY;BYDAY=" + rep("MO,TU,1MO,-1SU,", MB)))],
      ["RRULE 1 MB BYSETPOS", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=" + rep("1,-1,2,-2,", MB)))],
      ["RRULE 1 MB ;;;", wrap(ev("UID:a", "DTSTART:20261201T090000Z", "RRULE:FREQ=DAILY" + ";".repeat(MB)))],
      ["LOCATION 2000 × 400 sự kiện (regex)", wrap(Array.from({ length: 400 }, (_, i) => ev(`UID:l${i}`, "DTSTART:20261215T090000Z", "LOCATION:microsoft teams" + " ".repeat(1900) + "x")).join("\r\n"))],
      ["DESCRIPTION 20k × 40 sự kiện", wrap(Array.from({ length: 40 }, (_, i) => ev(`UID:d${i}`, "DTSTART:20261215T090000Z", "DESCRIPTION:https://" + "zoom.us/j/".repeat(2000))).join("\r\n"))],
      ["VTIMEZONE 3.000 thành phần", wrap(["BEGIN:VTIMEZONE", "TZID:Big", ...Array.from({ length: 3000 }, (_, i) => `BEGIN:STANDARD\r\nDTSTART:19${70 + (i % 30)}0101T000000\r\nTZOFFSETFROM:+0700\r\nTZOFFSETTO:+0${(i % 9) + 1}00\r\nRRULE:FREQ=YEARLY;BYMONTH=${(i % 12) + 1}\r\nEND:STANDARD`), "END:VTIMEZONE"].join("\r\n") + "\r\n" + ev("UID:a", "DTSTART;TZID=Big:20261215T090000", "RRULE:FREQ=DAILY;COUNT=40"))],
    ];
    const bad: string[] = [];
    for (const [name, text] of shapes) {
      const res = budget.run(`${name} (${(text.length / 1024) | 0} KB)`, () => run(text, W0, W1, "Asia/Ho_Chi_Minh"));
      try { checkOcc(res, W0, W1); } catch (e) { bad.push(`${name}: ${(e as Error).message}`); }
    }
    expect(bad).toEqual([]);
    console.log(`[fuzz-ical] ${budget.summary()}`);
  }, 300_000);

  it("DoS thuật toán: nhiều sự kiện RRULE COUNT lớn + DTSTART rất cũ, nhiều RECURRENCE-ID THISANDFUTURE cùng UID, EXDATE × lần lặp, VTIMEZONE xấu × nhiều năm — tổng thời gian có hạn", () => {
    const budget = new TimeBudget(8000, "DoS thuật toán");
    const wrap = (body: string): string => `BEGIN:VCALENDAR\r\n${body}\r\nEND:VCALENDAR\r\n`;
    const ev = (...l: string[]): string => ["BEGIN:VEVENT", ...l, "END:VEVENT"].join("\r\n");
    const cases: Array<[string, string, [number, number]?]> = [
      ["2.000 sự kiện DAILY COUNT=999999 từ 1970", wrap(Array.from({ length: 2000 }, (_, i) => ev(`UID:c${i}`, "DTSTART:19700101T090000Z", "RRULE:FREQ=DAILY;COUNT=999999")).join("\r\n"))],
      ["2.000 sự kiện WEEKLY BYDAY COUNT lớn từ năm 1", wrap(Array.from({ length: 2000 }, (_, i) => ev(`UID:c${i}`, "DTSTART:00010101T090000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU;COUNT=999999999")).join("\r\n"))],
      ["2.000 sự kiện MONTHLY BYSETPOS COUNT lớn", wrap(Array.from({ length: 2000 }, (_, i) => ev(`UID:c${i}`, "DTSTART:19000101T090000Z", "RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=99999999")).join("\r\n"))],
      ["1.000 sự kiện YEARLY BYWEEKNO/BYYEARDAY COUNT lớn", wrap(Array.from({ length: 1000 }, (_, i) => ev(`UID:c${i}`, "DTSTART:00010101T090000Z", i % 2 ? "RRULE:FREQ=YEARLY;BYWEEKNO=1,2,3,4,5,6,7,8,9,10,20,30,40,50,53;BYDAY=MO;COUNT=99999999" : "RRULE:FREQ=YEARLY;BYYEARDAY=1,50,100,150,200,250,300,366;COUNT=99999999")).join("\r\n"))],
      ["1.000 sự kiện HOURLY (không hỗ trợ)", wrap(Array.from({ length: 1000 }, (_, i) => ev(`UID:c${i}`, "DTSTART:20261201T090000Z", "RRULE:FREQ=HOURLY;COUNT=99999999")).join("\r\n"))],
      ["chuỗi DAILY 10.000 lần trong 1 cửa sổ 200 năm + 3.000 EXDATE", wrap(ev("UID:x", "DTSTART:20000101T090000Z", "RRULE:FREQ=DAILY", "EXDATE:" + Array.from({ length: 3000 }, (_, i) => `${2000 + (i % 100)}${String((i % 12) + 1).padStart(2, "0")}${String((i % 28) + 1).padStart(2, "0")}T090000Z`).join(",")), ), [Z("2000-01-01T00:00:00Z"), Z("2200-01-01T00:00:00Z")]],
      ["3.000 RECURRENCE-ID THISANDFUTURE cùng UID × chuỗi DAILY 10.000 lần", wrap([ev("UID:t", "DTSTART:20000101T090000Z", "RRULE:FREQ=DAILY", "SUMMARY:master"), ...Array.from({ length: 3000 }, (_, i) => ev("UID:t", `RECURRENCE-ID;RANGE=THISANDFUTURE:${2001 + (i % 20)}${String((i % 12) + 1).padStart(2, "0")}${String((i % 28) + 1).padStart(2, "0")}T090000Z`, `DTSTART:${2001 + (i % 20)}${String((i % 12) + 1).padStart(2, "0")}${String((i % 28) + 1).padStart(2, "0")}T100000Z`, `SUMMARY:f${i}`))].join("\r\n")), [Z("2000-01-01T00:00:00Z"), Z("2200-01-01T00:00:00Z")]],
      ["VTIMEZONE DAILY (xấu) × sự kiện YEARLY 8.000 năm", wrap(["BEGIN:VTIMEZONE", "TZID:Evil", "BEGIN:STANDARD", "DTSTART:19000101T000000", "TZOFFSETFROM:+0700", "TZOFFSETTO:+0800", "RRULE:FREQ=DAILY", "END:STANDARD", "BEGIN:DAYLIGHT", "DTSTART:19000102T000000", "TZOFFSETFROM:+0800", "TZOFFSETTO:+0700", "RRULE:FREQ=DAILY;INTERVAL=2", "END:DAYLIGHT", "END:VTIMEZONE", ev("UID:y", "DTSTART;TZID=Evil:00010101T090000", "RRULE:FREQ=YEARLY")].join("\r\n")), [Z("0001-01-01T00:00:00Z"), Z("9999-01-01T00:00:00Z")]],
      ["VTIMEZONE 300 thành phần RRULE ngẫu nhiên × DAILY nhiều năm", wrap([...vtimezone(makeRng(SEED), "Rnd").map((l) => (l.startsWith("TZID") ? "TZID:Rnd" : l)), ev("UID:z", "DTSTART;TZID=Rnd:19000101T090000", "RRULE:FREQ=MONTHLY")].join("\r\n")), [Z("1900-01-01T00:00:00Z"), Z("2300-01-01T00:00:00Z")]],
    ];
    const out: string[] = [];
    for (const [name, text, win] of cases) {
      const [from, to] = win ?? [W0, W1];
      const t0 = performance.now();
      const res = budget.run(name, () => run(text, from, to, "Asia/Ho_Chi_Minh"));
      checkOcc(res, from, to);
      out.push(`${name}: ${(performance.now() - t0).toFixed(0)} ms, ${res.length} lần`);
    }
    console.log(`[fuzz-ical] DoS thuật toán:\n  ${out.join("\n  ")}`);
  }, 300_000);

  it("TÁI HIỆN LỖI khuếch đại: N sự kiện DAILY/WEEKLY;COUNT lớn từ DTSTART cũ phải tốn thời gian ~ O(1)/sự kiện (không lặp tới MAX_PERIODS cho mỗi sự kiện)", () => {
    const text = `BEGIN:VCALENDAR\r\n${Array.from({ length: 2000 }, (_, i) => `BEGIN:VEVENT\r\nUID:c${i}\r\nDTSTART:19700101T090000Z\r\nRRULE:FREQ=${i % 2 ? "DAILY" : "WEEKLY"};COUNT=999999\r\nEND:VEVENT`).join("\r\n")}\r\nEND:VCALENDAR\r\n`;
    const t0 = performance.now();
    const res = expand(parseIcs(text), W0, W1, { localZone: "UTC" });
    const ms = performance.now() - t0;
    // 1.000 chuỗi DAILY × 31 ngày + 1.000 chuỗi WEEKLY × ~4-5 lần (thứ Năm: 1/1/1970 là thứ Năm)
    expect(res.length).toBeGreaterThan(30_000);
    // Trước khi sửa: ~15.000 ms (2.000 × 50.000 chu kỳ). Sau: vài chục ms; hạn 4.000 ms chừa dư cho máy bận.
    expect(ms, `mất ${ms.toFixed(0)} ms`).toBeLessThan(4000);
  }, 120_000);

  it("ngân sách công việc chung KHÔNG cắt lịch thực tế: 400 chuỗi MONTHLY;BYDAY=1MO;COUNT=60 từ 2022 vẫn ra đủ 400 lần ở tháng 12/2026 (và 400 chuỗi WEEKLY;BYDAY=MO,WE;COUNT=300)", () => {
    const evs = Array.from({ length: 400 }, (_, i) => ["BEGIN:VEVENT", `UID:m${i}`, "DTSTART:20220103T090000Z", "RRULE:FREQ=MONTHLY;BYDAY=1MO;COUNT=60", "END:VEVENT"].join("\r\n"));
    const wk = Array.from({ length: 400 }, (_, i) => ["BEGIN:VEVENT", `UID:w${i}`, "DTSTART:20250106T090000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=300", "END:VEVENT"].join("\r\n"));
    const res = expand(parseIcs(`BEGIN:VCALENDAR\r\n${[...evs, ...wk].join("\r\n")}\r\nEND:VCALENDAR\r\n`), W0, W1, { localZone: "UTC" });
    expect(res.filter((o) => o.uid.startsWith("m")).length).toBe(400);
    expect(res.filter((o) => o.uid.startsWith("w")).length).toBe(400 * 9); // T2,T4 tháng 12/2026: Mon 7,14,21,28 + Wed 2,9,16,23,30
  });

  it("ĐỐI CHIẾU với bộ sinh ngây thơ: expandRule DAILY/WEEKLY đơn giản (INTERVAL, COUNT, UNTIL, DTSTART 1970–2026, cửa sổ bất kỳ) cho đúng các lần k·interval", async () => {
    let compared = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const freq = r.pick(["DAILY", "WEEKLY"] as const);
      const interval = r.pick([1, 1, 2, 3, 7, 13, 100]);
      const start = Z("1970-01-01T00:00:00Z") + r.int(0, 56 * 366) * DAY + r.int(0, 86399) * 1000;
      const per = interval * (freq === "DAILY" ? 1 : 7) * DAY;
      const count = r.bool(0.7) ? r.pick([1, 2, 3, 10, 100, 5000, 999999]) : undefined;
      const untilMs = r.bool(0.3) ? start + r.int(0, 3000) * per : undefined;
      const from = start + r.int(-200, 6000) * DAY, to = from + r.int(0, 400) * DAY;
      const rule = parseRule(`FREQ=${freq};INTERVAL=${interval}${count !== undefined ? `;COUNT=${count}` : ""}`)!;
      const got = expandRule(rule, start, from, to, (w) => untilMs === undefined || w <= untilMs);
      const want: number[] = [];
      for (let k = 0; k < (count ?? 1e9); k++) {
        const w = start + k * per;
        if (w > to || (untilMs !== undefined && w > untilMs)) break;
        if (w >= from) want.push(w);
      }
      expect(got, `freq=${freq} interval=${interval} count=${String(count)} until=${String(untilMs)} start=${start} [${from},${to}]`).toEqual(want.slice(0, 10_000));
      compared += want.length;
    }, { runs: N(6000), seed: SEED + 6, name: "expandRule đối chiếu ngây thơ" });
    expect(compared, "phải có đủ lần xuất hiện để phép kiểm có nghĩa").toBeGreaterThan(N(1000) * 0.8);
    console.log(`[fuzz-ical] đối chiếu ngây thơ: ${compared} lần xuất hiện`);
  }, 120_000);
});
