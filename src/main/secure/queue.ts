/** Hàng đợi tuần tự: các việc bất đồng bộ (mã hóa Async rồi ghi) chạy lần lượt đúng thứ tự gọi, một việc lỗi không chặn việc sau. */
export interface SerialQueue {
  run<T>(job: () => Promise<T>): Promise<T>;
  /** Hoàn tất khi mọi việc đã xếp tới lúc gọi đã xong (kể cả lỗi). */
  idle(): Promise<void>;
}

export function createSerialQueue(): SerialQueue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run<T>(job: () => Promise<T>): Promise<T> {
      const p = tail.then(job, job);
      tail = p.catch(() => undefined);
      return p;
    },
    idle: () => tail.then(() => undefined),
  };
}
