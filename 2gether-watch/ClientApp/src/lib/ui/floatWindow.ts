/**
 * A small always-on-top window with our own page content in it (Document Picture-in-Picture), used
 * to keep the people in the room in sight over other tabs and apps. Unlike a floating <video> it
 * works whatever the room is watching. Only desktop browsers have it (Chrome, Edge, Firefox 151+), so
 * callers hide their button when {@link floatWindowSupported} says no.
 */

interface DocumentPip {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

const api = () => (globalThis as { documentPictureInPicture?: DocumentPip }).documentPictureInPicture;

export function floatWindowSupported(): boolean {
  return typeof api()?.requestWindow === "function";
}

/** The new window starts with an empty document: give it this page's styles, so components look the same. */
function copyStyles(from: Document, to: Document): void {
  for (const node of from.querySelectorAll<HTMLElement>("link[rel~=stylesheet], style")) {
    const sheet = (node as HTMLLinkElement | HTMLStyleElement).sheet;
    let copy: HTMLElement;
    try {
      // Written out as text, our own sheets apply at once instead of flashing unstyled.
      const css = [...sheet!.cssRules].map(r => r.cssText).join("\n");
      copy = to.createElement("style");
      copy.textContent = css;
    } catch {
      // Another site's sheet (the fonts) can't be read, only linked; so can one that is still loading.
      copy = to.importNode(node, true);
    }
    to.head.append(copy);
  }
}

/**
 * Opens the window (needs a click) and lets `render` fill it; what `render` returns runs once when
 * the window closes, whoever closes it. Resolves null when the browser says no.
 */
export async function openFloatWindow(
  options: { width: number; height: number; title: string; lang: string },
  render: (target: HTMLElement, win: Window) => () => void,
): Promise<Window | null> {
  let win: Window;
  try {
    win = await api()!.requestWindow({ width: options.width, height: options.height });
  } catch {
    return null;
  }
  const doc = win.document;
  doc.title = options.title;
  doc.documentElement.lang = options.lang;
  copyStyles(document, doc);
  const cleanup = render(doc.body, win);
  win.addEventListener("pagehide", cleanup, { once: true });
  return win;
}
