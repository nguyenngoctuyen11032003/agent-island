import { ControlsTab } from "../ControlsTab";
import { MirrorTab } from "../MirrorTab";
import { ruleOf } from "../dock-visibility";
import { mergedTab } from "./merged";
import type { IslandTabDef } from "../tabs-registry";

/**
 * Nút chủ "Điều khiển" (Agent E): MỘT nút, hai ngăn Điều khiển nhanh (Wi-Fi/Bluetooth/âm thanh) và Gương (webcam).
 * Hiện khi module Điều khiển bật. "mirror" giữ id để mở thẳng bằng open-tab, không có nút riêng.
 */
export const tabs: IslandTabDef[] = [
  {
    id: "controls",
    icon: "sliders",
    label: "controls.title",
    order: 40,
    tall: true,
    show: (s) => ruleOf("controls", s).show,
    Component: mergedTab([
      { id: "controls", label: "controls.title", Component: ControlsTab },
      { id: "mirror", label: "controls.mirror", Component: MirrorTab },
    ]),
  },
  { id: "mirror", icon: "camera", label: "controls.mirror", order: 41, mergedInto: "controls", show: () => false, Component: MirrorTab },
];
