/**
 * Picture-in-picture for the stage's own <video> (a video link, a shared file) or a screen share:
 * the browser floats it over other tabs and apps. YouTube and the other embeds live in iframes the
 * page can't put in a floating window, so the button only shows where there is a <video> to float.
 */

/** What the floating window's play/pause/seek buttons act on: the room, never just this tab. */
export interface PipControls {
  /** The room is playing (what everyone sees), not whether this <video> element runs. */
  isPlaying(): boolean;
  play(): void;
  pause(): void;
  /** Seek by this many seconds; absent where seeking makes no sense (a screen share). */
  seekBy?: (seconds: number) => void;
}

type PipDocument = Document & { pictureInPictureEnabled?: boolean; pictureInPictureElement?: Element | null; exitPictureInPicture?: () => Promise<void> };
type PipVideo = HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown>; disablePictureInPicture?: boolean };

/** The browser can float a <video> (Chrome, Edge, Safari incl. iOS, Firefox 130+ on desktop). */
export function pipSupported(doc: Document = document): boolean {
  const d = doc as PipDocument;
  return !!d.pictureInPictureEnabled && typeof (HTMLVideoElement.prototype as PipVideo).requestPictureInPicture === "function";
}

/** The element floating now, if any. */
export function pipElement(doc: Document = document): Element | null {
  return (doc as PipDocument).pictureInPictureElement ?? null;
}

/**
 * Float `video`, or bring it back if it (or another video of ours) is floating.
 * Resolves true when the video floats afterwards. Never throws: a refusal (no gesture, no
 * metadata yet, the user's settings) just leaves things as they were.
 */
export async function togglePip(video: HTMLVideoElement, doc: Document = document): Promise<boolean> {
  const d = doc as PipDocument;
  try {
    if (d.pictureInPictureElement) {
      const same = d.pictureInPictureElement === video;
      await d.exitPictureInPicture?.();
      if (same) return false;
    }
    const v = video as PipVideo;
    if (!v.requestPictureInPicture || v.disablePictureInPicture) return false;
    await v.requestPictureInPicture();
    return true;
  } catch {
    return false;
  }
}

const SEEK_STEP = 10;
const ACTIONS = ["play", "pause", "seekbackward", "seekforward"] as const;

/**
 * Keeps the floating window's buttons in sync with the room. While `video` floats:
 * - Chrome and Edge send its play/pause (and ±10 s) to the Media Session handlers set here,
 *   so the <video> doesn't move on its own;
 * - browsers that toggle the <video> directly (Safari, Firefox) are caught from its play/pause
 *   events and turned into room actions. If the room says no (a locked room), the <video> goes
 *   back to what the room is doing, so nobody drifts out of sync.
 * `refresh()` tells the window the room's state changed; `dispose()` undoes it all.
 */
export function routePipControls(video: HTMLVideoElement, controls: PipControls, doc: Document = document): { refresh(): void; dispose(): void } {
  const session = typeof navigator !== "undefined" ? navigator.mediaSession : undefined;
  const floating = () => pipElement(doc) === video;

  const setHandlers = (on: boolean) => {
    if (!session) return;
    for (const a of ACTIONS) {
      let handler: MediaSessionActionHandler | null = null;
      if (on) {
        if (a === "play") handler = () => controls.play();
        else if (a === "pause") handler = () => controls.pause();
        else if (controls.seekBy) handler = d => controls.seekBy!((a === "seekforward" ? 1 : -1) * (d.seekOffset ?? SEEK_STEP));
      }
      try { session.setActionHandler(a, handler); } catch { /* an action this browser doesn't know */ }
    }
    showState();
  };
  const showState = () => {
    if (!session || !floating()) return;
    try { session.playbackState = controls.isPlaying() ? "playing" : "paused"; } catch { /* read-only somewhere */ }
  };

  const onEnter = () => setHandlers(true);
  const onLeave = () => setHandlers(false);
  const onPlay = () => {
    if (!floating() || controls.isPlaying()) return showState();
    controls.play();
    if (!controls.isPlaying()) video.pause();
    showState();
  };
  const onPause = () => {
    if (!floating() || video.ended || !controls.isPlaying()) return showState();
    controls.pause();
    if (controls.isPlaying()) void video.play().catch(() => {});
    showState();
  };

  video.addEventListener("enterpictureinpicture", onEnter);
  video.addEventListener("leavepictureinpicture", onLeave);
  video.addEventListener("play", onPlay);
  video.addEventListener("pause", onPause);
  if (floating()) setHandlers(true);

  return {
    refresh: showState,
    dispose() {
      video.removeEventListener("enterpictureinpicture", onEnter);
      video.removeEventListener("leavepictureinpicture", onLeave);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      if (floating()) setHandlers(false);
    },
  };
}
