import { describe, expect, it } from "vitest";

import { ApiError } from "./api";
import {
  downloadOutcome,
  fileLinkFailure,
  isSignedLinkExpired,
  signedLinkExpiry,
} from "./file-link-renewal";

const NOW_MS = 2_000_000_000 * 1000;

describe("#1964 · signed file links in the chat", () => {
  it("reads exp from absolute and relative links", () => {
    expect(
      signedLinkExpiry("https://x.example/diagrams/dl/a.png?exp=123&sig=ab"),
    ).toBe(123);
    expect(signedLinkExpiry("/documents/dl/a.xlsx?exp=456&sig=ab")).toBe(456);
    expect(signedLinkExpiry("https://x.example/a.png")).toBeUndefined();
    expect(
      signedLinkExpiry("https://x.example/a.png?exp=soon"),
    ).toBeUndefined();
  });

  it("treats a link as expired shortly before its exp, never without one", () => {
    expect(isSignedLinkExpired("/d?exp=1999999999&sig=a", NOW_MS)).toBe(true);
    expect(isSignedLinkExpired("/d?exp=2000000010&sig=a", NOW_MS)).toBe(true);
    expect(isSignedLinkExpired("/d?exp=2000003600&sig=a", NOW_MS)).toBe(false);
    expect(isSignedLinkExpired("/d", NOW_MS)).toBe(false);
  });

  it("maps renew refusals to the chat message", () => {
    expect(
      fileLinkFailure(new ApiError(410, "x", '{"code":"file_link.too_old"}')),
    ).toBe("tooOld");
    expect(
      fileLinkFailure(
        new ApiError(404, "x", '{"code":"file_link.unknown_route"}'),
      ),
    ).toBe("unavailable");
    expect(
      fileLinkFailure(
        new ApiError(403, "x", '{"code":"file_link.invalid_signature"}'),
      ),
    ).toBe("failed");
    expect(
      fileLinkFailure(
        new ApiError(409, "x", '{"code":"file_link.not_granted"}'),
      ),
    ).toBe("notGranted");
    expect(fileLinkFailure(new Error("network"))).toBe("failed");
  });

  describe("download click", () => {
    const VALID = "/documents/dl/a.xlsx?exp=2000003600&sig=ab";
    const EXPIRED = "/documents/dl/a.xlsx?exp=1999999000&sig=ab";
    const notGranted = new ApiError(
      409,
      "x",
      '{"code":"file_link.not_granted"}',
    );
    const unknownRoute = new ApiError(
      404,
      "x",
      '{"code":"file_link.unknown_route"}',
    );

    it("opens the fresh link", () => {
      expect(downloadOutcome(VALID, { url: "/fresh" }, NOW_MS)).toEqual({
        url: "/fresh",
        failure: null,
      });
    });

    it("opens nothing and says why when the download path is not granted", () => {
      expect(downloadOutcome(VALID, { error: notGranted }, NOW_MS)).toEqual({
        url: null,
        failure: "notGranted",
      });
    });

    it("opens a still-valid link as it is on any other refusal", () => {
      expect(downloadOutcome(VALID, { error: unknownRoute }, NOW_MS)).toEqual({
        url: VALID,
        failure: null,
      });
      expect(
        downloadOutcome(VALID, { error: new Error("network") }, NOW_MS),
      ).toEqual({ url: VALID, failure: null });
    });

    it("opens nothing for an expired link the kernel refused", () => {
      expect(downloadOutcome(EXPIRED, { error: unknownRoute }, NOW_MS)).toEqual(
        { url: null, failure: "unavailable" },
      );
    });
  });
});
