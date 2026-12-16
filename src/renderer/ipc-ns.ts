/**
 * Client IPC có kiểu theo namespace (Phase 0). Kiểu lấy từ interface IslandApi mà mỗi agent khai báo ở types/<ns>.d.ts.
 *   const cal = api("calendar"); await cal.list();
 *   useEffect(() => onEvent("calendar", "changed", (items) => …), []);
 */
type Spec<N> = N extends keyof IslandApi ? IslandApi[N] : { methods: {}; events: {} };
type Methods<N> = Spec<N> extends { methods: infer M } ? M : {};
type Events<N> = Spec<N> extends { events: infer E } ? E : {};

export function api<N extends IslandNsName>(ns: N): Methods<N> {
  return new Proxy({}, {
    // "then" → undefined: client không bị coi là Promise khi bị await/return từ hàm async (sẽ gọi nhầm kênh "<ns>:then").
    get: (_t, name) => (typeof name === "string" && name !== "then" ? (...args: unknown[]) => window.island[ns].invoke(name, ...args) : undefined),
  }) as Methods<N>;
}

export function onEvent<N extends IslandNsName, E extends keyof Events<N> & string>(ns: N, event: E, cb: (data: Events<N>[E]) => void): () => void {
  return window.island[ns].on(event, cb);
}
