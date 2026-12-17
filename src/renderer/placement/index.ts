// Giao diện vị trí island M7 (vùng ui-place). Người tích hợp ghép <PlacementSettings … /> vào Cài đặt › Giao diện và nạp placement.css.
export { PlacementSettings, type PlacementSettingsProps } from "./PlacementSettings";
export { PlacementView, type PlacementViewProps, type UiPlacement } from "./PlacementView";
export { PlacementPreview } from "./PlacementPreview";
export { createPlaceApi, type PlaceApi } from "./api";
export { makeTl, usePl, type PlKey, type Tl } from "./i18n";
export { buildPreview, choiceOptions, decodeChoice, encodeChoice } from "./model";
