import { FEATURE_ICON } from "../../core/feature-icons";
import { ControlsTab } from "../ControlsTab";
import { ruleOf } from "../dock-visibility";
import type { IslandTabDef } from "../tabs-registry";

/** Nút "Điều khiển" (Agent E): Wi-Fi, Bluetooth, âm thanh. Hiện khi module Điều khiển bật. */
export const tabs: IslandTabDef[] = [
  {
    id: "controls",
    icon: FEATURE_ICON.controls,
    label: "controls.title",
    order: 40,
    tall: true,
    show: (s) => ruleOf("controls", s).show,
    Component: ControlsTab,
  },
];
