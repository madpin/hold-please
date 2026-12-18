import { expect, test } from "bun:test";
import { shareLink } from "./shareLink";

test("the browser origin determines which server the link opens", () => {
  expect(shareLink("http://localhost:5173", "/s/Abcdef12")).toBe(
    "http://localhost:5173/s/Abcdef12",
  );
  expect(shareLink("https://hold-please.example", "/s/Abcdef12")).toBe(
    "https://hold-please.example/s/Abcdef12",
  );
});
