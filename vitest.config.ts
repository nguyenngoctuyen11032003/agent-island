import { defineConfig } from "vitest/config";
// Repo không có tsconfig.json gốc nên esbuild của vitest không đọc được "jsx": "react-jsx" của tsconfig.renderer.json
// và biên dịch JSX kiểu cũ (React.createElement). Test nào nạp module có JSX chạy lúc import (icons.tsx) sẽ lỗi "React is not defined".
//
// Trên CI (runner Windows 4 nhân), nhiều worker cùng chạy test nặng (SQLite, tiến trình con, mô phỏng ngẫu nhiên) làm
// tiến trình chính không kịp nhận tin của worker: vitest báo `[vitest-worker]: Timeout calling "onTaskUpdate"` dù mọi test
// đều xanh và npm test thoát mã 1. Giới hạn 2 worker trên CI để tiến trình chính còn CPU; máy dev giữ mặc định.
const ci = !!process.env.CI;
export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    include: ["tests/**/*.test.ts"],
    ...(ci ? { pool: "forks", poolOptions: { forks: { maxForks: 2, minForks: 1 } } } : {}),
  },
});
