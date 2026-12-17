// Công cụ nhanh M8 (vùng tools-quick). Người tích hợp: ghép <QuickPanel/> vào tab Công cụ (ToolsTab) và <QuickSettings/> vào Cài đặt › Công cụ.
// CSS: src/renderer/styles/quick.css (tự nạp bởi feature-styles). Chuỗi: i18n.ts (tự chứa vi + en).
export { QuickPanel, QuickPanelView, ToolCard, type QuickPanelProps, type PanelViewProps } from "./QuickPanel";
export { QuickSettings, QuickSettingsView, type QuickSettingsProps } from "./QuickSettings";
export { ColorPicker, ColorPickerView } from "./ColorPicker";
export { Clocks, ClocksView, type ClocksProps } from "./Clocks";
export { UnitConverter, UnitConverterView } from "./UnitConverter";
export { Screenshot, ScreenshotView } from "./Screenshot";
export { createQuickApi, type QuickApi } from "./api";
export { makeTq, useTq, type Tq, type TqKey } from "./i18n";
