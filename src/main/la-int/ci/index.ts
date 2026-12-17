/**
 * Connector `ci` (Prompt 13.4): GitHub Actions + GitLab qua webhook. Không timer/poll/cổng nào của riêng nó:
 * máy chủ Live Activity định tuyến `POST /v1/webhook/:provider` tới `webhooks.github|gitlab`; handler trả LiveActivityInput và
 * MÁY CHỦ đẩy giá trị đó (source `builtin:ci`) qua đường kiểm schema. `stop()` gỡ mọi activity connector này đã trả ra.
 */
import type { LaCiSettings, LaConnector, LaConnectorDeps } from "../../../core/m9-types";
import { CiTracker, createCiWebhookHandlers } from "./webhook";

export { CI_SECRET_KEYS, CI_WEBHOOK_MAX_BODY, CiTracker, createCiWebhookHandlers } from "./webhook";
export { githubSignature, safeEqual, verifyGithubSignature, verifyGitlabToken } from "./verify";

export function createCiConnector(getConfig: () => LaCiSettings): LaConnector {
  const tracker = new CiTracker();
  let deps: LaConnectorDeps | null = null;
  let stopped = false;
  const h = createCiWebhookHandlers({ getConfig, tracker, isStopped: () => stopped });
  return {
    id: "ci",
    webhooks: { github: h.github, gitlab: h.gitlab },
    start(d) { deps = d; stopped = false; },
    stop() {
      stopped = true;
      const d = deps;
      deps = null;
      for (const id of tracker.drain()) {
        try { d?.remove(id); } catch { /* gỡ lỗi cũng không được làm sập supervisor */ }
      }
    },
  };
}
