// DPAPI THẬT qua PowerShell (chỉ Windows; dữ liệu giả, không ghi gì ra đĩa).
import { describe, expect, it } from "vitest";
import { createDpapi } from "../../src/main/secure/dpapi";

describe.skipIf(process.platform !== "win32")("createDpapi (thật)", () => {
  it("bọc rồi mở lại đúng; blob hỏng → undefined từng phần tử, không làm hỏng phần tử khác", async () => {
    const d = createDpapi({ timeoutMs: 25_000 });
    const x = Buffer.alloc(32, 7).toString("base64");
    const [blob] = (await d.run([{ op: "protect", data: x }]))!;
    expect(blob).toBeTruthy(); expect(blob).not.toContain(x);
    expect(await d.run([{ op: "open", data: "AAAA" }, { op: "open", data: blob! }, { op: "os-key", data: blob! }])).toEqual([undefined, x, undefined]);
  });
  it("không có PowerShell → undefined (không ném)", async () => {
    expect(await createDpapi({ exe: "khong-ton-tai.exe" }).run([{ op: "open", data: "AAAA" }])).toBeUndefined();
  });
});
