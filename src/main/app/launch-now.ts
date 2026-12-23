import type { LaunchTargets } from "../../core/agent-types";
import { launchTargets } from "../launch-targets";
import { ctx } from "./context";
import { views } from "./snapshot";

/** Danh sách thư mục + phiên giao việc được ngay lúc này. Dựa trên `views()`: đã bỏ dự án người dùng ẩn và phiên riêng của trợ lý. */
export function targetsNow(): LaunchTargets {
  return launchTargets(views(), { names: ctx.settings.projectNames });
}
