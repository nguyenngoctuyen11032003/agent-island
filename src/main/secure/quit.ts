/**
 * Việc ghi bất đồng bộ cần xong trước khi thoát (mã hóa Async rồi ghi: token lịch vừa làm mới…). KHÔNG import electron.
 * Nơi ghi `registerQuitFlush(fn)`; `boot.ts` nối vào `will-quit`: nếu còn việc đang chờ thì hoãn thoát tối đa `timeoutMs` rồi mới thoát hẳn.
 */
type Job = () => Promise<unknown>;
const jobs = new Set<Job>();

export function registerQuitFlush(job: Job): () => void { jobs.add(job); return () => { jobs.delete(job); }; }
export const hasQuitFlush = (): boolean => jobs.size > 0;

/** Chạy mọi việc song song; lỗi bị bỏ qua; quá hạn thì thôi (không treo việc thoát). */
export async function runQuitFlush(timeoutMs = 1500): Promise<void> {
  const all = [...jobs].map((j) => { try { return Promise.resolve(j()).catch(() => undefined); } catch { return Promise.resolve(); } });
  await Promise.race([Promise.all(all), new Promise<void>((r) => { const t = setTimeout(r, timeoutMs); t.unref?.(); })]);
}
