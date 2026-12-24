import { describe, expect, it } from "vitest";
import { videoWindowSize } from "./videoWindow";

describe("videoWindowSize", () => {
  it("follows the video's shape", () => {
    expect(videoWindowSize(1920, 1080)).toEqual({ width: 480, height: 270 });
    expect(videoWindowSize(1080, 1920)).toEqual({ width: 270, height: 480 });
  });
  it("is 16:9 while the shape is unknown", () => {
    expect(videoWindowSize(0, 0)).toEqual({ width: 480, height: 270 });
  });
  it("stays wide enough for the buttons and no taller than its limit", () => {
    expect(videoWindowSize(100, 1000)).toEqual({ width: 260, height: 480 });
  });
});
