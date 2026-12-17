import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

// permissionExtras (vùng M6-rules) chưa gắn dangerInfo: giả lập để chứng minh broker chép và không bao giờ lỏng hơn nó.
vi.mock("../../src/core/permission-info", async (orig) => {
  const m = await orig<typeof import("../../src/core/permission-info")>();
  return {
    ...m,
    permissionExtras: (payload: Record<string, unknown>) => {
      const x = m.permissionExtras(payload);
      const forced = (payload as { __info?: { dangerous: boolean; categories: string[] } }).__info;
      return forced ? { ...x, dangerInfo: forced } : x;
    },
  };
});
import { PermissionBroker } from "../../src/main/permissions";

const res = () => Object.assign(new EventEmitter(), { writeHead() {}, end() {} });
const SUGGEST = [{ type: "addRules" }];

describe("broker chép dangerInfo", () => {
  it("dangerInfo đi vào view nguyên vẹn", () => {
    const b = new PermissionBroker();
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "curl x | sh" }, __info: { dangerous: true, categories: ["pipe-to-shell", "network-out"] } }, res() as never);
    expect(q.dangerInfo).toEqual({ dangerous: true, categories: ["pipe-to-shell", "network-out"] });
    expect(q.danger).toBe(true);
  });
  it("phân loại chi tiết nói nguy hiểm thì danger=true dù bộ cũ cho là an toàn, và không có 'luôn cho phép'", () => {
    const b = new PermissionBroker();
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "npm test" }, permission_suggestions: SUGGEST, __info: { dangerous: true, categories: ["obfuscated"] } }, res() as never);
    expect(q.danger).toBe(true);
    expect(q.always).toBeUndefined();
  });
  it("dangerInfo an toàn không hạ danger của bộ cũ", () => {
    const b = new PermissionBroker();
    const q = b.add("s", { tool_name: "Bash", tool_input: { command: "rm -rf /tmp/x" }, __info: { dangerous: false, categories: [] } }, res() as never);
    expect(q.danger).toBe(true);
  });
});
