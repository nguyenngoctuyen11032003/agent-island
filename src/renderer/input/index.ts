// Tương tác laptop M7 (vùng ui-input). Người tích hợp: xem NOTES/input.md (đăng ký feature, preload, i18n, ghép vào App/Settings).
export { InputSettings, type InputSettingsProps } from "./InputSettings";
export { KeyHints, type KeyHintsProps } from "./KeyHints";
export { useIslandGestures, type IslandGestureHandlers, type UseIslandGesturesOptions } from "./use-island-gestures";
export { useDockNav, useScreenKeys, useActiveKeyHints, type UseDockNavOptions } from "./keys";
export { useFocusMode, fetchInputStatus, inputInvoke, type InputStatusView } from "./use-focus-mode";
export { dockNavInit, dockNavKey, dockNavSync, tabIndexOf, type DockItem } from "./dock-nav";
export { GLOBAL_SCOPE, createKeyRegistry, type KeyBinding, type KeyConflict } from "./key-registry";
export { makeTi, type Ti, type InputKey } from "./i18n";
export { readInputPrefs, HOTZONE_LIMITS, type InputPrefs } from "./model";
