// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { floatWindowSupported, openFloatWindow } from "./floatWindow";

const g = globalThis as { documentPictureInPicture?: unknown };
const options = { width: 300, height: 200, title: "In the room", lang: "tr" };

function fakeWindow() {
  const win = new EventTarget() as EventTarget & { document: Document };
  win.document = document.implementation.createHTMLDocument("");
  return win;
}

afterEach(() => { delete g.documentPictureInPicture; document.head.replaceChildren(); });

describe("floating window", () => {
  it("is only offered where the browser has it", () => {
    expect(floatWindowSupported()).toBe(false);
    g.documentPictureInPicture = { requestWindow: async () => fakeWindow() };
    expect(floatWindowSupported()).toBe(true);
  });

  it("carries the page's styles and language, and cleans up once when it closes", async () => {
    const style = document.createElement("style");
    style.textContent = ".tile { color: red; }";
    document.head.append(style);
    const win = fakeWindow();
    const requestWindow = vi.fn(async () => win);
    g.documentPictureInPicture = { requestWindow };
    const cleanup = vi.fn();

    const opened = await openFloatWindow(options, target => { target.textContent = "Ayşe"; return cleanup; });
    expect(opened).toBe(win);
    expect(requestWindow).toHaveBeenCalledWith({ width: 300, height: 200 });
    expect(win.document.head.querySelector("style")?.textContent).toContain(".tile");
    expect(win.document.documentElement.lang).toBe("tr");
    expect(win.document.title).toBe("In the room");
    expect(win.document.body.textContent).toBe("Ayşe");

    expect(cleanup).not.toHaveBeenCalled();
    win.dispatchEvent(new Event("pagehide"));
    win.dispatchEvent(new Event("pagehide"));
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when the browser refuses", async () => {
    g.documentPictureInPicture = { requestWindow: () => Promise.reject(new DOMException("no gesture", "NotAllowedError")) };
    const render = vi.fn(() => () => {});
    expect(await openFloatWindow(options, render)).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });
});
