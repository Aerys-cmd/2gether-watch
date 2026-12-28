import { mediaErrorReason } from "./html5";
import type { ErrorReason } from "./adapter";

/**
 * `ok`: this browser opened the link as a video (or audio). `bad`: it can't: a web page, a broken
 * link, a format it doesn't know. `unknown`: no answer in time (a slow host, or a phone that saves
 * data and won't load a hidden video), which is no reason to refuse the link.
 */
export type LinkCheck = { result: "ok" } | { result: "unknown" } | { result: "bad"; reason: ErrorReason };

export const LINK_CHECK_MS = 6000;

/** Opens a direct link in a hidden <video> (its first bytes only), before the whole room gets it. */
export function checkVideoLink(url: string, timeoutMs = LINK_CHECK_MS): Promise<LinkCheck> {
  return new Promise(resolve => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const finish = (r: LinkCheck) => {
      clearTimeout(timer);
      v.onloadedmetadata = v.onerror = null;
      v.removeAttribute("src");
      v.load(); // stops the download
      resolve(r);
    };
    const timer = setTimeout(() => finish({ result: "unknown" }), timeoutMs);
    v.onloadedmetadata = () => finish({ result: "ok" });
    v.onerror = () => finish({ result: "bad", reason: mediaErrorReason(v.error?.code) });
    v.src = url;
    v.load();
  });
}
