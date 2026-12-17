import { describe, expect, it, vi } from "vitest";
import { applyCodexExtras, alive, cleanArgv, codexResponse, memoOriginator, safeReload, safeSend, type ResLike, type SendTarget } from "../../src/main/integrate";
import { codexPermissionExtras } from "../../src/adapters/codex";
import { decisionOutput } from "../../src/core/permission-info";
import { handleSecondInstance, type WindowLike } from "../../src/main/single-instance";
import { allowMedia } from "../../src/main/features/controls";
import type { PermissionView } from "../../src/core/types";

function win(destroyed = false, wcDestroyed = false) {
  const sent: unknown[][] = [];
  const w: SendTarget & { sent: unknown[][]; reloads: number } = {
    sent, reloads: 0,
    isDestroyed: () => destroyed,
    webContents: { isDestroyed: () => wcDestroyed, send: (...a: unknown[]) => { sent.push(a); }, reload: () => { w.reloads++; } },
  };
  return w;
}

describe("safeSend / safeReload (timer chạy sau khi cửa sổ đóng)", () => {
  it("gửi khi cửa sổ còn sống", () => {
    const w = win();
    expect(safeSend(w, "state", 1)).toBe(true);
    expect(w.sent).toEqual([["state", 1]]);
    expect(safeReload(w)).toBe(true);
  });
  it("không gọi vào cửa sổ / renderer đã huỷ hoặc null", () => {
    for (const w of [win(true), win(false, true)]) {
      expect(safeSend(w, "toggle")).toBe(false);
      expect(safeReload(w)).toBe(false);
      expect(w.sent).toEqual([]);
      expect(w.reloads).toBe(0);
    }
    expect(safeSend(null, "x")).toBe(false);
    expect(alive(undefined)).toBe(false);
  });
  it("send ném lỗi (renderer vừa chết) không làm sập main", () => {
    const w = win();
    w.webContents.send = () => { throw new Error("Object has been destroyed"); };
    expect(safeSend(w, "x")).toBe(false);
  });
});

function fakeRes() {
  const r = { status: 0, headers: {} as Record<string, string>, body: "", closers: [] as Array<() => void> };
  const res: ResLike = {
    writeHead: (s, h) => { r.status = s; r.headers = h ?? {}; return res; },
    end: (b) => { r.body = b ?? ""; return res; },
    on: (_ev, fn) => { r.closers.push(fn); return res; },
  };
  return { r, res };
}

describe("codexResponse: câu trả lời quyền đúng schema Codex", () => {
  const payload = { tool_name: "shell", tool_input: { command: ["ls"] } };
  it("allow / deny → codexDecisionOutput", () => {
    for (const d of ["allow", "deny"] as const) {
      const { r, res } = fakeRes();
      const w = codexResponse(res);
      w.writeHead(200, { "content-type": "application/json" });
      w.end(decisionOutput(d, payload, {}, "codex"));
      expect(r.status).toBe(200);
      const j = JSON.parse(r.body);
      expect(j.hookSpecificOutput.hookEventName).toBe("PermissionRequest");
      expect(j.hookSpecificOutput.decision.behavior).toBe(d);
      expect(Object.keys(j.hookSpecificOutput.decision).sort()).toEqual(d === "deny" ? ["behavior", "message"] : ["behavior"]);
    }
  });
  it("hết hạn / để terminal hỏi ('{}') → chuỗi rỗng", () => {
    const { r, res } = fakeRes();
    const w = codexResponse(res);
    w.writeHead(200);
    w.end(decisionOutput("terminal", payload, {}, "codex"));
    expect(r.body).toBe("");
  });
  it("chuyển tiếp sự kiện close (người dùng trả lời ở terminal)", () => {
    const { r, res } = fakeRes();
    const fn = vi.fn();
    codexResponse(res).on("close", fn);
    r.closers.forEach((c) => c());
    expect(fn).toHaveBeenCalledOnce();
  });
});

describe("applyCodexExtras", () => {
  it("thay phần hiển thị bằng thông tin Codex, bỏ 'luôn cho phép' và câu hỏi", () => {
    const req: PermissionView = { id: 1, sessionId: "s", tool: "apply_patch", target: "?", detail: "?", danger: true, createdAt: 0, always: true, questions: [] };
    const patch = "*** Begin Patch\n*** Update File: /tmp/a.txt\n@@\n-old\n+new\n*** End Patch";
    const x = codexPermissionExtras({ tool_name: "apply_patch", tool_input: { command: ["apply_patch", patch] } });
    const out = applyCodexExtras(req, x);
    expect(out).toBe(req);
    expect(req.always).toBeUndefined();
    expect(req.questions).toBeUndefined();
    expect(req.detail).toBe(x.detail);
    expect(req.danger).toBe(x.danger);
  });
  it("lệnh shell nguy hiểm vẫn được đánh dấu", () => {
    const req: PermissionView = { id: 2, sessionId: "s", tool: "shell", target: "", detail: "", danger: false, createdAt: 0 };
    applyCodexExtras(req, codexPermissionExtras({ tool_name: "shell", tool_input: { command: ["bash", "-lc", "rm -rf /"] } }));
    expect(req.danger).toBe(true);
    expect(req.detail).toContain("rm -rf");
  });
});

describe("memoOriginator", () => {
  it("đọc một lần cho mỗi đường dẫn; không lưu khi chưa đọc được", () => {
    let n = 0, val: string | undefined;
    const read = (_p: string | undefined) => { n++; return val; };
    const m = memoOriginator(read);
    expect(m("/a.jsonl")).toBeUndefined();
    val = "codex_vscode";
    expect(m("/a.jsonl")).toBe("codex_vscode");
    expect(m("/a.jsonl")).toBe("codex_vscode");
    expect(n).toBe(2);
    expect(m(42)).toBeUndefined();
    expect(n).toBe(2);
  });
});

describe("lần mở thứ hai (handleSecondInstance + cleanArgv)", () => {
  const island = (): WindowLike & { calls: string[] } => {
    const calls: string[] = [];
    return { calls, isDestroyed: () => false, isMinimized: () => true, isVisible: () => false, restore: () => calls.push("restore"), showInactive: () => calls.push("show"), moveTop: () => calls.push("top") };
  };
  it("không có --settings → đưa island lên, không mở Cài đặt", () => {
    const w = island(); const openSettings = vi.fn();
    expect(handleSecondInstance(cleanArgv(["app.exe"]), { island: () => w, openSettings })).toBe("island");
    expect(openSettings).not.toHaveBeenCalled();
    expect(w.calls).toEqual(["restore", "show", "top"]);
  });
  it("--settings → mở Cài đặt", () => {
    const openSettings = vi.fn();
    expect(handleSecondInstance(cleanArgv(["app.exe", "--settings"]), { island: () => island(), openSettings })).toBe("settings");
    expect(openSettings).toHaveBeenCalledOnce();
  });
  it("argv lạ bị lọc", () => {
    expect(cleanArgv(["a", 1, null, "--settings"])).toEqual(["a", "--settings"]);
    expect(cleanArgv("--settings")).toEqual([]);
  });
});

describe("quyền media (configureMediaPermissions với micOk)", () => {
  it("micro của island/Cài đặt vẫn được cấp khi module Điều khiển tắt (giọng nói, barge-in)", () => {
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["audio"], controlsOn: false })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: undefined, controlsOn: false })).toBe(true);
  });
  it("camera chỉ khi module Điều khiển bật; cửa sổ khác không bao giờ", () => {
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["video"], controlsOn: false })).toBe(false);
    expect(allowMedia({ permission: "media", isIsland: true, mediaTypes: ["video"], controlsOn: true })).toBe(true);
    expect(allowMedia({ permission: "media", isIsland: false, mediaTypes: ["audio"], controlsOn: true })).toBe(false);
    expect(allowMedia({ permission: "notifications", isIsland: true, mediaTypes: undefined, controlsOn: true })).toBe(false);
  });
});

describe("codexResponse: trạng thái kết nối của response gốc phải lộ ra cho PermissionBroker", () => {
  const fake = (over: Record<string, unknown> = {}) => ({ writeHead: () => ({}), end: () => ({}), on: () => ({}), destroyed: false, writableEnded: false, socket: { destroyed: false }, ...over }) as unknown as ResLike;

  it("phản chiếu destroyed / writableEnded / socket.destroyed theo thời gian thực (getter, không chụp một lần)", () => {
    const raw = fake() as unknown as Record<string, unknown> & { socket: { destroyed: boolean } };
    const w = codexResponse(raw as unknown as ResLike) as unknown as { destroyed?: boolean; writableEnded?: boolean; socket?: { destroyed: boolean } };
    expect(w.destroyed).toBe(false);
    expect(w.writableEnded).toBe(false);
    raw.destroyed = true;
    raw.writableEnded = true;
    raw.socket.destroyed = true;
    expect(w.destroyed).toBe(true);
    expect(w.writableEnded).toBe(true);
    expect(w.socket?.destroyed).toBe(true);
  });

  it("broker: yêu cầu Codex có kết nối đã chết thì decide() trả false, không báo thành công giả", async () => {
    const { PermissionBroker } = await import("../../src/main/permissions");
    const writes: string[] = [];
    const raw = { destroyed: false, writableEnded: false, socket: { destroyed: false }, writeHead: () => ({}), end: (b?: string) => { writes.push(String(b)); return {}; }, on: () => ({}) };
    const b = new PermissionBroker();
    const req = b.add("s1", { tool_name: "Bash", tool_input: { command: "ls" } }, codexResponse(raw as unknown as ResLike) as never, "codex");
    raw.socket.destroyed = true; // hook Codex đã bỏ đi nhưng sự kiện 'close' chưa phát
    expect(b.decide(req.id, "allow")).toBe(false);
    expect(writes).toEqual([]);
  });
});
