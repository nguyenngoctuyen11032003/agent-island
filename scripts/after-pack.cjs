// Bỏ thư viện GPU mà app không bao giờ nạp: tăng tốc phần cứng tắt (src/main/index.ts), không chỗ nào dùng WebGL/WebGPU
// (tests/release/after-pack.test.ts canh). Bộ cài nhỏ hơn, cài nhanh hơn, ít tệp cho phần mềm diệt virus quét hơn.
const { rmSync } = require("node:fs");
const { join } = require("node:path");

const UNUSED = ["dxcompiler.dll", "dxil.dll", "vk_swiftshader.dll", "vk_swiftshader_icd.json", "vulkan-1.dll"];

exports.UNUSED = UNUSED;
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  for (const f of UNUSED) rmSync(join(context.appOutDir, f), { force: true });
};
