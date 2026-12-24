// Câu app tự đọc to quanh một thẻ đang chờ: không câu nào được chứa cụm tự nó duyệt được thẻ (mic có thể nghe lại loa).
import { describe, expect, it } from "vitest";
import { containsApprovalPhrase } from "../../src/core/voice-approval";
import { cardReply } from "../../src/core/voice-intent";
import assistant from "../../src/renderer/i18n/assistant";

const SPOKEN = ["voiceCardAsk", "voiceCardDanger", "voiceCardButton", "voiceCardResume", "voiceAllowed", "voiceUnclear", "voiceDone", "voiceSkipped", "tapEach", "tapAgent", "openAppAskSay"] as const;

describe("câu đọc to về thẻ", () => {
  for (const lang of ["vi", "en"] as const) {
    it(`${lang}: đủ chuỗi và không chứa lời duyệt`, () => {
      const t = assistant[lang] as Record<string, string>;
      for (const k of SPOKEN) {
        expect(t[k], k).toBeTruthy();
        expect(containsApprovalPhrase(t[k]!.replace("{app}", "Notepad")), `${k}: ${t[k]}`).toBe(false);
      }
    });
  }
});

describe("lời duyệt kèm loại việc hiện trên màn hình phải đúng là lời được nhận", () => {
  for (const lang of ["vi", "en"] as const) {
    it(lang, () => {
      const t = assistant[lang] as Record<string, string>;
      for (const c of ["send", "delete", "purchase"] as const) {
        const phrase = t[`phrase_${c}`]!;
        expect(cardReply(phrase), phrase).toMatchObject({ type: "yes", level: "strict", category: c });
      }
      expect(t.voiceSayFull).toContain("{phrase}");
    });
  }
});
