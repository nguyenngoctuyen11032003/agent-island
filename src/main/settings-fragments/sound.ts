import { DEFAULT_CUE_SETTINGS, type CueSettings } from "../../core/cue-center";
import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

/**
 * Cài đặt "sound": âm báo theo từng sự kiện (core/cue-center.ts). Công tắc chung vẫn là `settings.sound`.
 * Renderer đọc settings.features.sound và lưu bằng settings:set { features: { sound: { …phần đổi } } }.
 */
const sound = defineFragment<CueSettings>({
  ns: "sound",
  defaults: { ...DEFAULT_CUE_SETTINGS },
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      volume: int(r.volume, 0, 100, fb.volume),
      need: bool(r.need, fb.need), done: bool(r.done, fb.done), error: bool(r.error, fb.error), stopped: bool(r.stopped, fb.stopped),
      limit: bool(r.limit, fb.limit), reminder: bool(r.reminder, fb.reminder),
      repeatNeed: bool(r.repeatNeed, fb.repeatNeed), awayRecap: bool(r.awayRecap, fb.awayRecap),
      doneMinSec: int(r.doneMinSec, 0, 600, fb.doneMinSec),
    };
  },
});
export default sound;
