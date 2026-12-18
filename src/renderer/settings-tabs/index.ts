import { tab as agents } from "./agents";
import { tab as appearance } from "./appearance";
import { tab as assistant } from "./assistant";
import { tab as calendar } from "./calendar";
import { tab as codex } from "./codex";
import { tab as controls } from "./controls";
import { tab as cu } from "./cu";
import { tab as ent } from "./ent";
import { tab as health } from "./health";
import { tab as inbox } from "./inbox";
import { tab as live } from "./live";
import { tab as profiles } from "./profiles";
import { tab as notifications } from "./notifications";
import { tab as peeks } from "./peeks";
import { tab as smart } from "./smart";
import type { SettingsTabDef } from "./types";
import { tab as tools } from "./tools";
import { tab as trouble } from "./trouble";
import { tab as updates } from "./updates";
import { tab as power } from "./power";

/** Trang Cài đặt của các tính năng (stub null bị bỏ qua). File CHUNG: chỉ Phase 0 / người tích hợp sửa. */
export const SETTINGS_TABS: readonly SettingsTabDef[] = [appearance, smart, assistant, cu, agents, codex, calendar, controls, peeks, notifications, inbox, profiles, ent, tools, live, updates, power, health, trouble].filter((x): x is SettingsTabDef => !!x);
