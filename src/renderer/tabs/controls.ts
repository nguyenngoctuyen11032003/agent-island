import { ControlsTab } from "../ControlsTab";
import { MirrorTab } from "../MirrorTab";
import type { IslandTabDef } from "../tabs-registry";

/** Hai tab island của Agent E, cùng hiện khi module Điều khiển bật: Điều khiển nhanh (Wi-Fi/Bluetooth/âm thanh) và Gương (webcam). */
export const tabs: IslandTabDef[] = [
  {
    id: "controls",
    icon: "sliders",
    label: "controls.title",
    order: 40,
    tall: true,
    show: (s) => s.settings.modules.controls === true,
    Component: ControlsTab,
  },
  {
    id: "mirror",
    icon: "camera",
    label: "controls.mirror",
    order: 41,
    show: (s) => s.settings.modules.controls === true,
    Component: MirrorTab,
  },
];
