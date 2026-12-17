import { mainModule as codex } from "../features/codex";
import { laModule } from "../features/la";
import { mainModule as updater } from "../updater";
import { mainModule as calendar } from "./calendar";
import { mainModule as controls } from "./controls";
import { audioModule, chipsModule, gameModule, studyModule } from "./ent";
import type { MainModule } from "./host";
import { mainModule as inbox } from "./inbox";
import { mainModule as lyrics } from "./lyrics";
import { mainModule as notifications } from "./notifications";
import { mainModule as peeks } from "./peeks";
import { mainModule as profile } from "./profile";

/**
 * Module nền của các tính năng mới (module có sẵn vẫn đăng ký trong index.ts vì cần phụ thuộc riêng).
 * File CHUNG: chỉ Phase 0 / người tích hợp sửa. Mọi module ở đây mặc định TẮT (DEFAULTS.modules trong settings.ts).
 */
export const FEATURE_MODULES: ReadonlyArray<{ id: string; owner: string; mod: MainModule | null }> = [
  { id: "calendar", owner: "D", mod: calendar },
  { id: "controls", owner: "E", mod: controls },
  { id: "peeks", owner: "F", mod: peeks },
  { id: "notifications", owner: "F", mod: notifications },
  { id: "lyrics", owner: "F", mod: lyrics },
  { id: "updater", owner: "G", mod: updater },
  { id: "codex", owner: "C", mod: codex },
  { id: "inbox", owner: "integrator", mod: inbox },
  { id: "profile", owner: "integrator", mod: profile },
  { id: "audio", owner: "integrator", mod: audioModule },
  { id: "game", owner: "integrator", mod: gameModule },
  { id: "chips", owner: "integrator", mod: chipsModule },
  { id: "study", owner: "integrator", mod: studyModule },
  { id: "liveactivity", owner: "integrator", mod: laModule },
];

export const FEATURE_MODULE_IDS = FEATURE_MODULES.map((m) => m.id);

/** Module đã cài đặt thật (bỏ stub null). Module khai sai id bị bỏ qua và báo lỗi, không làm sập app. */
export function featureModules(list = FEATURE_MODULES, report: (m: string) => void = console.error): MainModule[] {
  const out: MainModule[] = [];
  for (const e of list) {
    if (!e.mod) continue;
    if (e.mod.id !== e.id) { report(`Module của agent ${e.owner} có id "${e.mod.id}", cần "${e.id}": bỏ qua.`); continue; }
    out.push(e.mod);
  }
  return out;
}
