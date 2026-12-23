import { describe, expect, it } from "vitest";
import { createAside, shouldStepAside } from "../../src/main/providers/agent/aside";

/** Island không bao giờ hiện khi trợ lý có thể bấm/gõ thật; tạm dừng thì hiện để người dùng nói thêm. */
const cu = (state: string, current: string | null = null) => ({ session: { state, current } }) as never;
const run = (o: object) => ({ state: "running", cu: true, computer: true, ...o }) as never;

function rig() {
  let visible = true;
  const cbs: Array<() => void> = [];
  const w = { isDestroyed: () => false, isVisible: () => visible, hide() { visible = false; }, showInactive() { visible = true; for (const c of cbs) c(); }, on: (_: "show", c: () => void) => cbs.push(c) };
  return { a: createAside(() => w), w, seen: () => visible };
}

describe("island nhường chỗ khi trợ lý thao tác máy", () => {
  it("việc thao tác máy: ẩn khi chạy, hiện khi tạm dừng, ẩn lại ngay khi tiếp tục, hiện khi xong", () => {
    const { a, seen } = rig();
    a.run(run({})); expect(seen()).toBe(false);
    a.cu(cu("running", "Nhấp (1,2)")); expect(seen()).toBe(false);
    a.cu(cu("paused")); expect(seen()).toBe(true);
    a.cu(cu("running")); expect(seen()).toBe(false);
    a.run(run({ state: "followup" })); expect(seen()).toBe(true);
  });
  it("đang có hành động dở thì KHÔNG hiện dù đã báo tạm dừng / chờ duyệt", () => {
    for (const s of ["paused", "stopped", "running"]) expect(shouldStepAside(run({}), { state: s, current: "kéo" })).toBe(true);
    expect(shouldStepAside(run({ state: "waiting" }), { state: "running", current: "kéo" })).toBe(true);
    expect(shouldStepAside(run({ state: "waiting" }), { state: "running", current: null })).toBe(false);
  });
  it("nơi khác bật island lên giữa chừng ⇒ ẩn lại ngay", () => {
    const { a, w, seen } = rig();
    a.run(run({})); w.showInactive(); expect(seen()).toBe(false);
    a.run(run({ state: "done" })); expect(seen()).toBe(true);
  });
  it("việc làm chung có kèm điều khiển máy: chỉ ẩn từ lúc bắt đầu thao tác; không kèm thì không bao giờ ẩn", () => {
    const { a, seen } = rig();
    a.run(run({ computer: undefined })); a.cu(cu("armed")); expect(seen()).toBe(true);
    a.cu(cu("armed", "Nhấp")); expect(seen()).toBe(false);
    a.cu(cu("running")); expect(seen()).toBe(false);
    const b = rig(); b.a.run(run({ computer: undefined, cu: false })); b.a.cu(cu("running", "x")); expect(b.seen()).toBe(true);
  });
  it("island đang ẩn vì lý do khác thì không tự bật lên", () => {
    const { a, w, seen } = rig();
    w.hide(); a.run(run({})); a.run(run({ state: "done" })); expect(seen()).toBe(false);
  });
});
