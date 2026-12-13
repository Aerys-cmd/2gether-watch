import { describe, expect, it } from "vitest";
import { inviteLink, qrPath, telegramUrl, whatsappUrl } from "./invite";

describe("invite links", () => {
  it("adds the inviter's language except for English", () => {
    expect(inviteLink("https://x.test", "/room/abc", "en")).toBe("https://x.test/room/abc");
    expect(inviteLink("https://x.test", "/room/abc", "tr")).toBe("https://x.test/room/abc?l=tr");
  });

  it("builds share-app links with the text and link encoded", () => {
    expect(whatsappUrl("Watch “A&B” with me", "https://x.test/room/a?l=tr"))
      .toBe("https://wa.me/?text=Watch%20%E2%80%9CA%26B%E2%80%9D%20with%20me%20https%3A%2F%2Fx.test%2Froom%2Fa%3Fl%3Dtr");
    expect(telegramUrl("Hi", "https://x.test/room/a")).toBe("https://t.me/share/url?url=https%3A%2F%2Fx.test%2Froom%2Fa&text=Hi");
  });

  it("draws a QR code with a quiet zone", async () => {
    const { d, size } = await qrPath("https://x.test/room/abc");
    expect(size).toBe(21 + 4 + 4); // version 2 for this length, 2 modules each side
    expect(d.startsWith("M2 2h1v1h-1z")).toBe(true); // finder pattern's top-left corner
  });
});
