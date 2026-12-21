import { describe, expect, it } from "vitest";
import { errorReason } from "./youtube";
import { mediaErrorReason } from "./html5";

describe("player error reasons", () => {
  it("maps YouTube onError codes", () => {
    expect([2, 5, 100, 101, 150, 999].map(errorReason)).toEqual(["invalid", "embed", "removed", "owner", "owner", "other"]);
  });

  it("maps HTML5 MediaError codes", () => {
    expect([1, 2, 3, 4, undefined].map(mediaErrorReason)).toEqual(["aborted", "network", "decode", "unsupported", "unsupported"]);
  });
});
