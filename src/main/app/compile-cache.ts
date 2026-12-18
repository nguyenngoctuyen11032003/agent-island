import { app } from "electron";
import { join } from "node:path";
import { mark } from "./startup-marks";

/**
 * Bộ nhớ đệm biên dịch V8 cho mã main (Node `module.enableCompileCache`, có sẵn trong Node ≥ 22.1, không thêm phụ thuộc).
 * PHẢI là import ĐẦU TIÊN của index.ts: chỉ các module được require SAU nó mới dùng cache. Lần chạy đầu ghi cache, các lần sau
 * bỏ bước phân tích/biên dịch JS của ~vài trăm tệp main. Lỗi (thư mục khóa, Node cũ) thì bỏ qua, app chạy như cũ.
 */
mark("main-entry");
try {
  const m = require("node:module") as { enableCompileCache?: (dir?: string) => unknown };
  if (typeof m.enableCompileCache === "function") m.enableCompileCache(join(app.getPath("userData"), "compile-cache"));
} catch { /* không có cache thì thôi */ }
