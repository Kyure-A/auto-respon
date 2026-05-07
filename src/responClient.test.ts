import { describe, expect, it } from "vitest";
import { sanitizePageText } from "./responClient.js";

describe("sanitizePageText", () => {
  it("removes common respon page boilerplate from error excerpts", () => {
    expect(
      sanitizePageText(
        [
          "筑波大学",
          "English | スマホ",
          "番号が正しくありません。",
          "アプリ未設定の方は",
          "アプリに設定するサーバは",
          "https://atmnb.tsukuba.ac.jp/",
          "© 2020 respon, Inc. All rights reserved."
        ].join("\n")
      )
    ).toBe("番号が正しくありません。");
  });
});
