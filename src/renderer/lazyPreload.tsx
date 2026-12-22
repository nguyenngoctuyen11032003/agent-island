import { lazy, useState, type ComponentType } from "react";

/**
 * `React.lazy` có nạp trước: chunk đã về thì dựng thẳng, không qua Suspense. Cần thế vì React giữ khung chờ tối thiểu ~300 ms
 * một khi đã hiện, kể cả khi chunk nằm sẵn trên máy (island đứng ở khung xương gần nửa giây rồi mới đổi cỡ lần hai).
 */
export function lazyPreload<P extends object>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | null = null;
  let pending: Promise<ComponentType<P>> | null = null;
  const preload = () => (pending ??= load().then((c) => (ready = c), (e: unknown) => { pending = null; throw e; }));
  const Lazy = lazy(() => preload().then((c) => ({ default: c }))) as unknown as ComponentType<P>;
  function Preloadable(props: P) {
    // Chốt loại thành phần lúc gắn: đổi giữa chừng sẽ gỡ và dựng lại cả tab (mất Live, bản nháp).
    const [C] = useState<ComponentType<P>>(() => ready ?? Lazy);
    return <C {...props} />;
  }
  return Object.assign(Preloadable, { preload: () => void preload().catch(() => undefined) });
}
