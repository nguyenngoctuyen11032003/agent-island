import { defineConfig } from "vitest/config";
// Repo không có tsconfig.json gốc nên esbuild của vitest không đọc được "jsx": "react-jsx" của tsconfig.renderer.json
// và biên dịch JSX kiểu cũ (React.createElement). Test nào nạp module có JSX chạy lúc import (icons.tsx) sẽ lỗi "React is not defined".
export default defineConfig({ esbuild: { jsx: "automatic" }, test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 30_000 } });
