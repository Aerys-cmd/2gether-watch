import { describe, expect, it } from "vitest";
import en from "./en";
import tr from "./tr";
import es from "./es";
import pt from "./pt";
import de from "./de";
import fr from "./fr";
import { detectLang, format, matchLang, tIn } from "./index.svelte";

const placeholders = (m: unknown): string[] =>
  [...new Set(JSON.stringify(m).match(/\{\w+\}/g) ?? [])].sort();

describe("i18n", () => {
  it.each([["tr", tr], ["es", es], ["pt", pt], ["de", de], ["fr", fr]] as const)("%s has every key with the same placeholders", (_, dict) => {
    expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as (keyof typeof en)[]) {
      expect(placeholders(dict[k]), k).toEqual(placeholders(en[k]));
    }
  });

  it("picks a saved choice, then the browser's languages, then English", () => {
    expect(detectLang("de", ["tr-TR"])).toBe("de");
    expect(detectLang(null, ["ja", "pt-BR", "en"])).toBe("pt");
    expect(detectLang("xx", ["ja"])).toBe("en");
    expect(matchLang("FR_ca")).toBe("fr");
  });

  it("fills placeholders and picks plural forms", () => {
    expect(tIn("en", "unread.pill", { n: 1 })).toBe("1 new message");
    expect(tIn("en", "unread.pill", { n: 3 })).toBe("3 new messages");
    expect(tIn("tr", "chat.joined", { name: "Ayşe" })).toBe("Ayşe katıldı");
    expect(format("en", "{a} and {b}", { a: 1 })).toBe("1 and {b}");
  });
});
