/** Chống treo mạng (A5-08, A5-09). Thuần: không phụ thuộc electron, fetch được truyền vào để test. */

export interface IdleAbort {
  signal: AbortSignal;
  /** Có dữ liệu mới: gia hạn đồng hồ. */
  touch(): void;
  /** Xong việc: dừng đồng hồ. */
  done(): void;
  /** Bị hủy vì im lặng quá hạn (không phải do tín hiệu cha). */
  timedOut(): boolean;
}

/** Tín hiệu hủy khi `idleMs` trôi qua không có `touch()`, hoặc khi `parent` hủy. */
export function idleAbort(parent: AbortSignal | undefined, idleMs: number): IdleAbort {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let to = false;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { to = true; ac.abort(); }, idleMs); };
  const onParent = () => { clearTimeout(timer); ac.abort(); };
  if (parent?.aborted) ac.abort(); else { parent?.addEventListener("abort", onParent, { once: true }); arm(); }
  return {
    signal: ac.signal,
    touch: () => { if (!ac.signal.aborted) arm(); },
    done: () => { clearTimeout(timer); parent?.removeEventListener("abort", onParent); },
    timedOut: () => to,
  };
}

/** GET/POST có giới hạn thời gian, kiểm `res.ok`, trả JSON. Lỗi HTTP không đọc thân (tránh coi trang lỗi là dữ liệu). */
export async function fetchJsonOk<T = unknown>(url: string, init: RequestInit, timeoutMs: number, fetchFn: typeof fetch = fetch): Promise<T> {
  const g = idleAbort(init.signal ?? undefined, timeoutMs);
  try {
    const res = await fetchFn(url, { ...init, signal: g.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ${new URL(url).host}`);
    return (await res.json()) as T;
  } catch (e) {
    if (g.timedOut()) throw new Error(`Quá thời gian chờ ${new URL(url).host} (${Math.round(timeoutMs / 1000)} giây)`);
    throw e;
  } finally { g.done(); }
}
