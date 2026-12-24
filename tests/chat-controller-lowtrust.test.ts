import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import type { ChatStreamPayload } from "../src/core/provider-types";
import { containsApprovalPhrase } from "../src/core/voice-approval";
import { ChatController, sanitizeSendOptions } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";

/** Câu nghe không chắc (lowTrust: nhỏ/xa/đoán): không tự làm, hành động nằm lại thành thẻ. */
function make(o: { actions?: IslandAction[]; task?: boolean } = {}) {
  const store = new ChatStore();
  const ran: IslandAction[] = [];
  let asked = 0;
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: (_p: ChatStreamPayload) => undefined, streamThrottleMs: 1,
    autoAct: () => true,
    openApp: (q) => (/notepad/i.test(q) ? { label: "Notepad", lang: "vi" } : null),
    openPath: (q) => `C:/apps/${q}.lnk`,
    activeTask: () => (o.task ? { kind: "computer", state: "running", task: "vẽ con mèo trong Paint", startedAt: 0, steps: 1, steers: [], queued: 0 } : null),
    runAction: async (a) => { ran.push(a); return { ok: true }; },
    converse: async () => { asked++; return { text: "Mình làm ngay nhé.", actions: o.actions ?? [], tokens: 1 }; },
  });
  const say = async (text: string, opts?: unknown) => {
    const r = c.send(null, text, "voice", opts) as { convId: string };
    await new Promise<void>((res) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); res(); } }, 2); });
    await new Promise((res) => setTimeout(res, 10));
    const msg = store.get(r.convId)!.messages[1]!;
    return { content: msg.content, states: (msg.actions ?? []).map((a) => a.state) };
  };
  return { say, ran, asked: () => asked };
}

const work: IslandAction = { type: "work", task: "tóm tắt PDF trên Desktop" };

describe("lowTrust: nghe không chắc thì không tự làm", () => {
  it("tùy chọn gửi nhận cờ lowTrust", () => {
    expect(sanitizeSendOptions({ lowTrust: true })).toEqual({ lowTrust: true });
    expect(sanitizeSendOptions({ lowTrust: "yes" })).toEqual({});
  });
  it("việc mô hình đề xuất: thẻ chờ, không chạy (không có cờ thì chạy ngay như cũ)", async () => {
    const low = make({ actions: [work] });
    expect((await low.say("tóm tắt PDF trên Desktop", { lowTrust: true })).states).toEqual(["pending"]);
    expect(low.ran).toEqual([]);
    const ok = make({ actions: [work] });
    expect((await ok.say("tóm tắt PDF trên Desktop")).states).toEqual(["done"]);
  });
  it("lệnh làm tắt (mở ứng dụng, mở video): cũng chỉ ra thẻ và hỏi lại, lời hỏi không chứa cụm duyệt", async () => {
    for (const q of ["mở notepad", "mở bài Lạc Trôi trên YouTube"]) {
      const t = make();
      const r = await t.say(q, { lowTrust: true });
      expect(r.states, q).toEqual(["pending"]);
      expect(t.ran, q).toEqual([]);
      expect(r.content, q).not.toMatch(/Mình mở|Opening/);
      expect(containsApprovalPhrase(r.content), r.content).toBe(false);
      expect(t.asked()).toBe(0);
    }
  });
  it("thêm việc vào việc đang chạy phải chờ; dừng việc thì vẫn làm ngay (dừng là an toàn)", async () => {
    const steer = make({ task: true });
    expect((await steer.say("vẽ thêm con gà", { lowTrust: true })).states).toEqual(["pending"]);
    expect(steer.ran).toEqual([]);
    const stop = make({ task: true });
    expect((await stop.say("dừng vẽ", { lowTrust: true })).states).toEqual(["done"]);
    expect(stop.ran.map((a) => a.type)).toEqual(["stop_task"]);
  });
});

describe("lời trả lời và trạng thái thẻ nói đúng việc đang xảy ra", () => {
  it("việc lẽ ra tự chạy bị giữ lại vì nghe không chắc: câu trả lời nói rõ là chưa làm, không chứa cụm duyệt", async () => {
    const low = make({ actions: [work] });
    const r = await low.say("tóm tắt PDF trên Desktop", { lowTrust: true });
    expect(r.content).toContain("Mình làm ngay nhé.");
    expect(r.content).toMatch(/chưa tự làm/);
    expect(containsApprovalPhrase(r.content.split("\n").at(-1)!), r.content).toBe(false);
    expect((await make({ actions: [work] }).say("tóm tắt PDF trên Desktop")).content).toBe("Mình làm ngay nhé.");
    expect((await make().say("hôm nay trời thế nào", { lowTrust: true })).content).toBe("Mình làm ngay nhé.");
  });
  it("việc đang khởi động: giao diện nhận ngay là thẻ đã xử lý (không còn mời trả lời bằng giọng)", async () => {
    const store = new ChatStore();
    const events: Array<{ type: string; state?: string }> = [];
    let finish!: (v: { ok: boolean }) => void;
    const c = new ChatController({
      store, projects: () => [], emit: (e) => events.push(e as never), preview: () => undefined, emitStream: () => undefined, streamThrottleMs: 1, autoAct: () => true,
      runAction: () => new Promise((res) => { finish = res; }),
      converse: async () => ({ text: "Ok.", actions: [work], tokens: 1 }),
    });
    const r = c.send(null, "tóm tắt PDF trên Desktop", "voice") as { convId: string };
    await new Promise((res) => setTimeout(res, 30));
    expect(events.filter((e) => e.type === "action").map((e) => e.state)).toEqual(["done"]);
    finish({ ok: false });
    await new Promise((res) => setTimeout(res, 10));
    expect(events.filter((e) => e.type === "action").map((e) => e.state)).toEqual(["done", "failed"]);
    expect(store.get(r.convId)!.messages[1]!.actions![0]!.state).toBe("failed");
  });
});
