import { runSourceContract } from "./helpers/source-contract";
import { createAgentSource } from "../../src/main/inbox/sources/agent";
import { createCalendarSource } from "../../src/main/inbox/sources/calendar";
import { createWindowsToastSource, type ToastHooks } from "../../src/main/inbox/sources/windows-toast";

// Mọi nguồn của người tích hợp phải qua hợp đồng nguồn chung (NOTES/inbox-design.md P20).
runSourceContract("agent", () => ({ source: createAgentSource() }));
runSourceContract("calendar", () => ({ source: createCalendarSource() }));
runSourceContract("windows-toast", () => {
  const hooks: ToastHooks = { platform: "win32", attach: () => () => {}, resync: () => true, showTestToast: async () => true };
  return { source: createWindowsToastSource(hooks) };
});
