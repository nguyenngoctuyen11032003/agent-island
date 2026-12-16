import { homedir } from "node:os";
import { join } from "node:path";

export const DATA_DIR = join(homedir(), ".agent-island");
export const TOKEN_FILE = join(DATA_DIR, "token");
export const CONFIG_FILE = join(DATA_DIR, "config.json");
export const SPOOL_FILE = join(DATA_DIR, "spool.ndjson");
export const SESSIONS_FILE = join(DATA_DIR, "sessions.json");
export const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const CLAUDE_SETTINGS = join(CLAUDE_DIR, "settings.json");
export const CODEX_DIR = process.env.CODEX_HOME || join(homedir(), ".codex");
export const CODEX_HOOKS = join(CODEX_DIR, "hooks.json");
