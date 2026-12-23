import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";
// Repo không có tsconfig.json gốc nên esbuild của vitest không đọc được "jsx": "react-jsx" của tsconfig.renderer.json
// và biên dịch JSX kiểu cũ (React.createElement). Test nào nạp module có JSX chạy lúc import (icons.tsx) sẽ lỗi "React is not defined".
// `env.AGENT_ISLAND_HOME`: test nạp src/main/paths.ts không bao giờ trỏ vào ~/.agent-island thật.
export default defineConfig({ esbuild: { jsx: "automatic" }, test: { include: ["tests/**/*.test.ts"], env: { AGENT_ISLAND_HOME: join(tmpdir(), "agent-island-vitest") }, testTimeout: 30_000, hookTimeout: 30_000 } });
