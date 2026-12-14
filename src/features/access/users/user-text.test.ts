import { describe, expect, it } from "vitest";

import { EMAIL_PATTERN } from "./user-text";

describe("EMAIL_PATTERN", () => {
  it.each([
    "user@intranet",
    "admin@localhost",
    "mara.koehler@example.com",
    "jörg@münchen.example",
  ])("accepts %s, which the kernel accepts", (mail) => {
    expect(EMAIL_PATTERN.test(mail)).toBe(true);
  });

  it.each(["user", "user@", "@intranet", "a@@b", "a@b@c", "a b@c", "a@b c"])(
    "rejects %s",
    (mail) => {
      expect(EMAIL_PATTERN.test(mail)).toBe(false);
    },
  );
});
