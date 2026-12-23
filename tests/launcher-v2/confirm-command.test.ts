// Lệnh cần xác nhận: hỏi lại nguồn (chỉ mục đang dựng) giữa hai lần Enter không được làm mất mốc xác nhận.
import { describe, expect, it } from "vitest";
import { commandsProvider } from "../../src/main/launcher/providers/system";

const setup = () => {
  const state = { now: 1000, ran: 0 };
  const provider = commandsProvider();
  const ask = async (text: string) => {
    const deps = { now: () => state.now, runCommand: async () => { state.ran++; return { ok: true }; } };
    const hits = await provider.search({ deps, mode: "command", text, vi: true, now: state.now } as never);
    return hits.find((h) => h.key === "cmd:lnc:clearUsage")!.run({ alt: false } as never);
  };
  return { state, ask };
};

describe("xác nhận lệnh", () => {
  it("Enter lần hai sau khi danh sách được dựng lại thì chạy", async () => {
    const { state, ask } = setup();
    expect((await ask("xóa lịch sử")).ok).toBe(false);
    state.now += 1700;
    expect((await ask("xóa lịch sử")).ok).toBe(true);
    expect(state.ran).toBe(1);
    expect((await ask("xóa lịch sử")).ok).toBe(false); // lần sau phải xác nhận lại
  });
  it("quá hạn hoặc đổi câu gõ thì hỏi lại", async () => {
    const { state, ask } = setup();
    await ask("xóa lịch sử");
    state.now += 11_000;
    expect((await ask("xóa lịch sử")).ok).toBe(false);
    expect((await ask("xóa lịch")).ok).toBe(false);
    expect(state.ran).toBe(0);
  });
});
