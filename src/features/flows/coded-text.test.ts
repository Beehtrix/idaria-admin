/** K4a — the zone codes of Core #2565 name the trigger and the zone. */
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import de from "../../../messages/de/workflows.json";
import { zoneErrorText } from "./coded-text";

const t = createTranslator({
  locale: "de",
  messages: { workflows: de },
  namespace: "workflows",
}) as unknown as (key: string, values?: Record<string, string>) => string;

describe("zoneErrorText", () => {
  it("names an unknown zone and its trigger", () => {
    const text = zoneErrorText(
      {
        code: "invalid_cron_timezone",
        message:
          "trigger 'tr' has unknown time zone 'Mars/Base' (expected an IANA name such as 'Europe/Berlin' or 'UTC')",
      },
      t,
    );
    expect(text).toContain("tr");
    expect(text).toContain("Mars/Base");
  });

  it("tells a zone on a non-schedule trigger apart", () => {
    const text = zoneErrorText(
      {
        code: "invalid_cron_timezone",
        message:
          "event trigger 'tr' carries a time zone, which only a cron trigger can use",
      },
      t,
    );
    expect(text).toBe(
      "Trigger tr (event): Eine Zeitzone gibt es nur bei Zeitplan-Triggern.",
    );
  });

  it("names both zones of a repeated schedule", () => {
    const text = zoneErrorText(
      {
        code: "conflicting_cron_timezone",
        message:
          "trigger 'tr2' repeats cron '0 9 * * *' with another time zone ('UTC' and 'Europe/Berlin')",
      },
      t,
    );
    expect(text).toContain("0 9 * * *");
    expect(text).toContain("UTC");
    expect(text).toContain("Europe/Berlin");
  });

  it("leaves other messages to the kernel", () => {
    expect(
      zoneErrorText({ code: "invalid_cron_timezone", message: "other" }, t),
    ).toBeNull();
    expect(
      zoneErrorText({ code: "unknown_event_ref", message: "x" }, t),
    ).toBeNull();
  });
});
