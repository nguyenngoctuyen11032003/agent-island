import type { FeatureDef } from "../ipc-registry";
import * as adapters from "./adapters";
import * as agentx from "./agentx";
import * as calendar from "./calendar";
import * as codex from "./codex";
import * as controls from "./controls";
import * as cuF from "./cu";
import * as ent from "./ent";
import * as cfg from "./cfg";
import * as inbox from "./inbox";
import * as input from "./input";
import * as mediaExtras from "./media-extras";
import * as notifications from "./notifications";
import * as onb from "./onb";
import * as orbF from "./orb";
import * as pair from "./pair";
import * as peeks from "./peeks";
import * as place from "./place";
import * as perm from "./perm";
import * as profile from "./profile";
import * as providers from "./providers";
import * as lncF from "./lnc";
import * as focusF from "./focus";
import * as taskF from "./task";
import * as rmdF from "./rmd";
import * as noteF from "./note";
import * as clipF from "./clip";
import * as shfF from "./shf";
import * as qtF from "./qt";
import * as quotaF from "./quota";
import * as laF from "./la";
import * as privF from "./priv";
import * as healthF from "./health";
import * as startupF from "./startup";
import * as smartF from "./smart";
import * as troubleF from "./trouble";
import * as release from "./release";
import * as remote from "./remote";
import * as workF from "./work";

/**
 * Danh sách feature + tiền tố IPC được cấp. File CHUNG: chỉ Phase 0 / người tích hợp sửa.
 * Mỗi tiền tố ở đây phải có trong NAMESPACES của src/main/preload.ts (test tests/rails/ipc-registry.test.ts kiểm tra).
 */
export const FEATURES: readonly FeatureDef[] = [
  { id: "providers", prefixes: ["chat:", "providers:"], register: providers.register }, // Agent A
  { id: "codex", prefixes: ["codex:"], register: codex.register }, // Agent C
  { id: "calendar", prefixes: ["calendar:"], register: calendar.register }, // Agent D
  { id: "controls", prefixes: ["controls:", "mirror:"], register: controls.register }, // Agent E
  { id: "peeks", prefixes: ["peeks:"], register: peeks.register }, // Agent F
  { id: "notifications", prefixes: ["notif:"], register: notifications.register }, // Agent F
  { id: "media-extras", prefixes: ["media:"], register: mediaExtras.register }, // Agent F
  { id: "inbox", prefixes: ["inbox:"], register: inbox.register }, // M2
  { id: "ent", prefixes: ["audio:", "game:", "chips:", "study:"], register: ent.register }, // M5
  { id: "profile", prefixes: ["profile:"], register: profile.register }, // M4
  { id: "release", prefixes: ["update:", "platform:"], register: release.register }, // Agent G
  { id: "perm", prefixes: ["perm:"], register: perm.register }, // M6
  { id: "adapters", prefixes: ["adapters:"], register: adapters.register }, // M6
  { id: "remote", prefixes: ["remote:"], register: remote.register }, // M6
  { id: "agentx", prefixes: ["agentx:"], register: agentx.register }, // M6
  { id: "input", prefixes: ["input:"], register: input.register }, // M7
  { id: "place", prefixes: ["place:"], register: place.register }, // M7
  { id: "cfg", prefixes: ["cfg:"], register: cfg.register }, // M7
  { id: "pair", prefixes: ["pair:"], register: pair.register }, // M7
  { id: "onb", prefixes: ["onb:"], register: onb.register }, // M7
  { id: "lnc", prefixes: ["lnc:"], register: lncF.register }, // M8
  { id: "focus", prefixes: ["focus:"], register: focusF.register }, // M8
  { id: "task", prefixes: ["task:"], register: taskF.register }, // M8
  { id: "rmd", prefixes: ["rmd:"], register: rmdF.register }, // M8
  { id: "note", prefixes: ["note:"], register: noteF.register }, // M8
  { id: "clip", prefixes: ["clip:"], register: clipF.register }, // M8
  { id: "shf", prefixes: ["shf:"], register: shfF.register }, // M8
  { id: "qt", prefixes: ["qt:"], register: qtF.register }, // M8
  { id: "la", prefixes: ["la:"], register: laF.register }, // M9
  { id: "priv", prefixes: ["priv:"], register: privF.register }, // M10
  { id: "health", prefixes: ["health:"], register: healthF.register }, // M11
  { id: "startup", prefixes: ["startup:"], register: startupF.register }, // g12-install
  { id: "smart", prefixes: ["smart:"], register: smartF.register }, // UX-B
  { id: "orb", prefixes: ["orb:"], register: orbF.register }, // ux-smart-ui
  { id: "work", prefixes: ["work:"], register: workF.register }, // h-agent: chế độ làm việc
  { id: "quota", prefixes: ["quota:"], register: quotaF.register }, // i-quota: hạn mức Claude/Codex
  { id: "trouble", prefixes: ["trouble:"], register: troubleF.register }, // g12-docs
  { id: "cu", prefixes: ["cu:"], register: cuF.register }, // h-cu
];
