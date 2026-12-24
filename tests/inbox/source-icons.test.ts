import { describe, expect, it } from "vitest";
import { agentPlaceOfRoutes, builtinIconKey, builtinOfKey, ICON_KEY, iconKeyOf, isSelfToast } from "../../src/core/app-identity";
import { agentEventToRaw } from "../../src/main/inbox/sources/agent";
import { InboxStore } from "../../src/main/inbox/store";
import { input } from "./store-helpers";

describe("icon theo nơi agent chạy và thông báo của chính app", () => {
  it("đường của mục agent cho biết nơi chạy; không rõ thì không đoán", () => {
    expect(agentPlaceOfRoutes("agent|vscode")).toBe("vscode");
    expect(agentPlaceOfRoutes("x", ["agent|desktop"])).toBe("desktop");
    expect(agentPlaceOfRoutes("agent|cli")).toBe("cli");
    for (const r of ["agent|claude", "agent|codex", "agent|unknown", "windows-toast|vscode"]) expect(agentPlaceOfRoutes(r)).toBeUndefined();
  });

  it("yêu cầu quyền mang theo nơi chạy, tiêu đề vẫn là tên agent", () => {
    const raw = agentEventToRaw({ type: "permission", sessionId: "s", project: "p", agent: "claude", where: "vscode", tool: "Bash", at: 1 });
    expect(raw.routeHint).toBe("vscode");
    expect(raw.senderName).toBe("Claude");
  });

  it("khóa icon dựng sẵn đúng dạng, tra ngược được, không trùng khóa AUMID", () => {
    for (const b of ["island", "vscode", "desktop", "cli"] as const) {
      expect(builtinIconKey(b)).toMatch(ICON_KEY);
      expect(builtinOfKey(builtinIconKey(b))).toBe(b);
    }
    expect(builtinOfKey(iconKeyOf("Microsoft.VisualStudioCode"))).toBeUndefined();
  });

  it("nhận toast của chính app theo AUMID hoặc tên", () => {
    expect(isSelfToast("vn.ics.agent-island.dev", "Electron")).toBe(true);
    expect(isSelfToast(undefined, "Agent Island")).toBe(true);
    expect(isSelfToast("Zalo", "Zalo")).toBe(false);
  });
});

describe("hộp thư không gộp hai phiên agent", () => {
  it("hai phiên (VS Code và terminal) xin cùng một quyền là hai mục", async () => {
    const store = await InboxStore.open({ persist: false });
    try {
      const same = { sourceId: "agent", logicalSource: "agent", title: "Claude xin quyền: Bash", matchText: "Claude xin quyền: Bash du-an" };
      const a = store.ingest(input({ ...same, routeHint: "vscode", externalId: "perm|s1|1" }));
      const b = store.ingest(input({ ...same, routeHint: "cli", externalId: "perm|s2|2" }));
      expect([a.outcome, b.outcome]).toEqual(["stored", "stored"]);
      expect(b.itemId).not.toBe(a.itemId);
    } finally { store.close(); }
  });
});
