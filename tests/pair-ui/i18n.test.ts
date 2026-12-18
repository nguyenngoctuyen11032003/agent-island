import { describe, expect, it } from "vitest";
import dict, { fmt, makeTr, trMaybe } from "../../src/renderer/phone/i18n";
import { LOG_GROUPS } from "../../src/renderer/phone/model";
import { PAIRING_CODE_TTL_MS, type PairingLogKind } from "../../src/core/m7-types";

const KINDS: PairingLogKind[] = ["pair-start", "pair-ok", "pair-fail", "connect", "decide", "revoke", "lockout", "reject"];

describe("i18n phone", () => {
  it("vi và en cùng bộ khóa, không chuỗi rỗng, khóa không có dấu chấm", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    for (const lang of ["vi", "en"] as const) for (const [k, s] of Object.entries(dict[lang])) { expect(s, `${lang}.${k}`).not.toBe(""); expect(k.includes(".")).toBe(false); }
  });
  it("biến {…} của vi và en trùng nhau ở từng khóa", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(dict.vi)) expect(vars((dict.en as Record<string, string>)[k]!), k).toEqual(vars((dict.vi as Record<string, string>)[k]!));
  });
  it("có câu cho mọi loại nhật ký, nhóm lọc, lý do chặn, lỗi tên, mốc thời gian", () => {
    const need = [
      ...KINDS.map((k) => `log_${k.replace("-", "_")}`), "log_unknown", ...LOG_GROUPS.map((g) => `logF_${g}`),
      ...["tls", "disabled", "need_perm", "need_iface", "iface_missing"].map((b) => `pairBlock_${b}`),
      ...["empty", "long", "dup", "chars", "failed"].map((r) => `nameErr_${r}`),
      "t_never", "t_now", "t_min", "t_hour", "t_day",
      "errStart", "errCancel", "errRename", "errRevoke", "errRevokeAll", "errRevokeSave", "errIface", "errLogClear", "errSettings", "errRefresh",
    ];
    for (const lang of ["vi", "en"] as const) for (const k of need) expect(trMaybe(lang, k), `${lang}.${k}`).not.toBeNull();
  });
  it("câu mô hình đe dọa nói đúng: không hứa bảo mật tuyệt đối, nói rõ cái KHÔNG bảo vệ", () => {
    for (const lang of ["vi", "en"] as const) {
      const all = [dict[lang].threatIn, dict[lang].threatOut, dict[lang].threatNote, dict[lang].enableD].join(" ").toLowerCase();
      expect(all).not.toMatch(/tuyệt đối an toàn|hoàn toàn an toàn|100%|absolutely secure|completely secure|unhackable/);
    }
    expect(dict.vi.threatNote).toMatch(/không có cách nào đảm bảo/i);
    expect(dict.en.threatNote).toMatch(/nothing can guarantee/i);
    expect(dict.vi.threatOut).toMatch(/bị mất|bị chiếm|mã độc/);
    expect(dict.en.threatOut).toMatch(/lost|infected/);
  });
  it("câu về lệnh nguy hiểm nhắc xác nhận lần hai", () => {
    expect(dict.vi.dangerD).toMatch(/lần hai/);
    expect(dict.en.dangerD).toMatch(/second confirmation/);
  });
  it("câu về mã nói '2 phút' khớp hằng TTL", () => {
    expect(PAIRING_CODE_TTL_MS).toBe(120_000);
    expect(dict.vi.liveCode).toContain("2 phút");
    expect(dict.en.liveCode).toContain("2 minutes");
  });
  it("fmt chèn biến, giữ biến thiếu; makeTr rơi về vi rồi về khóa", () => {
    expect(fmt("Ghép {name}", { name: "Pixel" })).toBe("Ghép Pixel");
    expect(fmt("{a} {b}", { a: 1 })).toBe("1 {b}");
    expect(makeTr("en")("codeAria", { digits: "1 2" })).toBe("Pairing code: 1 2");
    expect(makeTr("vi")("khong-co" as never)).toBe("khong-co");
    expect(trMaybe("vi", "khong-co")).toBeNull();
  });
});
