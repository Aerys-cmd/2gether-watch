import { describe, expect, it } from "vitest";
import { isNoise, readConfig } from "./errors";

describe("error reporting config", () => {
  it("is off unless the page turns it on, and never carries a DSN", () => {
    expect(readConfig({}).enabled).toBe(false);
    expect(readConfig({ errors: "on", release: "1.2.0" })).toEqual({ enabled: true, release: "1.2.0", environment: undefined });
  });

  it("drops errors we can't act on", () => {
    expect(isNoise("Script error.", [])).toBe(true);
    expect(isNoise("x is undefined", ["chrome-extension://abc/content.js"])).toBe(true);
    expect(isNoise("x is undefined", ["https://2gether.watch/app/room.js"])).toBe(false);
  });
});
