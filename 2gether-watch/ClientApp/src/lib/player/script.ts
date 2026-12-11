const pending = new Map<string, Promise<void>>();

/** Load a third-party player SDK once; resolves when `ready()` reports its global is there. */
export function loadScript(src: string, ready: () => boolean, timeoutMs = 15000): Promise<void> {
  if (ready()) return Promise.resolve();
  let p = pending.get(src);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      const t = setTimeout(() => fail(new Error("timeout")), timeoutMs);
      const fail = (e: Error) => { clearTimeout(t); pending.delete(src); s.remove(); reject(e); };
      s.onload = () => { clearTimeout(t); ready() ? resolve() : fail(new Error("loaded without its API")); };
      s.onerror = () => fail(new Error("failed to load"));
      document.head.appendChild(s);
    });
    pending.set(src, p);
  }
  return p;
}
