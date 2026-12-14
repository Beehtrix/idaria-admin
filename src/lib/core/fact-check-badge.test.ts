import { describe, expect, it } from "vitest";

import type { FactCheckSummary } from "./chat-sessions";
import { factCheckBadgeView } from "./fact-check-badge";

function summary(overrides: Partial<FactCheckSummary> = {}): FactCheckSummary {
  return {
    badge: "verified",
    status: "approved",
    claimCount: 2,
    contradictionCount: 0,
    unverifiedCount: 0,
    retryCount: 0,
    latencyMs: 40,
    mode: "shadow",
    ...overrides,
  };
}

const BADGES: FactCheckSummary["badge"][] = [
  "verified",
  "partial",
  "corrected",
  "failed",
  "unverified",
  "unavailable",
];
const STATUSES: FactCheckSummary["status"][] = [
  "approved",
  "approved_with_disclaimer",
  "blocked",
  "skipped",
  "unavailable",
];

describe("factCheckBadgeView — green only with evidence", () => {
  it("shows a verified summary with checked claims as green", () => {
    expect(factCheckBadgeView(summary())).toEqual({
      state: "verified",
      tone: "success",
      hint: "verified",
      count: 2,
    });
  });

  it("never renders green for any other badge / status / claim-count combination", () => {
    for (const badge of BADGES) {
      for (const status of STATUSES) {
        for (const claimCount of [0, 3]) {
          const view = factCheckBadgeView(
            summary({ badge, status, claimCount }),
          );
          const isEvidencedVerified =
            badge === "verified" && status === "approved" && claimCount > 0;
          expect(
            view?.tone === "success",
            `${badge}/${status}/${String(claimCount)}`,
          ).toBe(isEvidencedVerified);
        }
      }
    }
  });

  it("treats a verified badge without checked claims as not verified", () => {
    const view = factCheckBadgeView(summary({ claimCount: 0 }));
    expect(view?.state).toBe("unverified");
    expect(view?.tone).toBe("neutral");
  });
});

describe("factCheckBadgeView — distinct states", () => {
  it('skipped turns are "not verified", explained by their reason', () => {
    const base = {
      badge: "unverified",
      status: "skipped",
      claimCount: 0,
    } as const;
    expect(
      factCheckBadgeView(summary({ ...base, reason: "no_trigger" }))?.hint,
    ).toBe("noTrigger");
    expect(
      factCheckBadgeView(summary({ ...base, reason: "no_claims" }))?.hint,
    ).toBe("noClaims");
    expect(
      factCheckBadgeView(summary({ ...base, reason: "no_checkable_claims" }))
        ?.hint,
    ).toBe("noCheckableClaims");
    expect(
      factCheckBadgeView(summary({ ...base, reason: "incomplete_coverage" }))
        ?.hint,
    ).toBe("incompleteCoverage");
    const generic = factCheckBadgeView(summary(base));
    expect(generic).toMatchObject({
      state: "unverified",
      tone: "neutral",
      hint: "unverified",
    });
  });

  it("an unavailable factCheck is its own neutral state", () => {
    const view = factCheckBadgeView(
      summary({
        badge: "unavailable",
        status: "unavailable",
        reason: "pipeline_error",
        claimCount: 0,
      }),
    );
    expect(view).toMatchObject({
      state: "unavailable",
      tone: "neutral",
      hint: "unavailable",
    });
  });

  it("partial, corrected and failed keep their own tones and counts", () => {
    expect(
      factCheckBadgeView(
        summary({
          badge: "partial",
          status: "approved_with_disclaimer",
          unverifiedCount: 1,
        }),
      ),
    ).toEqual({ state: "partial", tone: "warning", hint: "partial", count: 1 });
    expect(
      factCheckBadgeView(
        summary({ badge: "corrected", status: "approved", retryCount: 1 }),
      ),
    ).toMatchObject({ state: "corrected", tone: "info" });
    expect(
      factCheckBadgeView(
        summary({ badge: "failed", status: "blocked", contradictionCount: 2 }),
      ),
    ).toEqual({ state: "failed", tone: "danger", hint: "failed", count: 2 });
  });

  it("an answer checked only in part is partial and says how many claims were not checked", () => {
    expect(
      factCheckBadgeView(
        summary({
          badge: "partial",
          status: "approved_with_disclaimer",
          claimCount: 3,
          unverifiedCount: 1,
          uncheckedCount: 1,
        }),
      ),
    ).toEqual({
      state: "partial",
      tone: "warning",
      hint: "partialUnchecked",
      count: 1,
    });
  });

  it("an answer the fact check did not read in full is partial and says so", () => {
    expect(
      factCheckBadgeView(
        summary({
          badge: "partial",
          status: "approved_with_disclaimer",
          claimCount: 3,
          unverifiedCount: 1,
          uncheckedCount: 1,
          uncoveredCount: 1,
        }),
      ),
    ).toEqual({
      state: "partial",
      tone: "warning",
      hint: "partialCoverage",
      count: 2,
    });
  });

  it("a corrected badge needs every claim confirmed, otherwise it is partial", () => {
    // A retry that confirmed one claim and checked none of the other three.
    expect(
      factCheckBadgeView(
        summary({
          badge: "corrected",
          status: "approved_with_disclaimer",
          claimCount: 4,
          unverifiedCount: 3,
          uncheckedCount: 3,
          retryCount: 1,
        }),
      ),
    ).toEqual({
      state: "partial",
      tone: "warning",
      hint: "partialUnchecked",
      count: 3,
    });
    expect(
      factCheckBadgeView(
        summary({ badge: "corrected", unverifiedCount: 1, retryCount: 1 }),
      )?.state,
    ).toBe("partial");
  });

  it('"none confirmed" names only the claims a check ran on', () => {
    expect(
      factCheckBadgeView(
        summary({
          badge: "unverified",
          status: "approved_with_disclaimer",
          claimCount: 3,
          unverifiedCount: 3,
          uncheckedCount: 1,
        }),
      ),
    ).toEqual({
      state: "unverified",
      tone: "neutral",
      hint: "noneConfirmed",
      count: 2,
    });
  });

  it('claims checked but none confirmed are "not verified", or unavailable when every check failed', () => {
    const checked = {
      status: "approved_with_disclaimer",
      claimCount: 2,
      unverifiedCount: 2,
    } as const;
    expect(
      factCheckBadgeView(summary({ ...checked, badge: "unverified" })),
    ).toEqual({
      state: "unverified",
      tone: "neutral",
      hint: "noneConfirmed",
      count: 2,
    });
    expect(
      factCheckBadgeView(summary({ ...checked, badge: "unavailable" })),
    ).toMatchObject({
      state: "unavailable",
      tone: "neutral",
      hint: "checkFailed",
    });
  });

  it("never shows more than the counts back", () => {
    // Green needs every claim confirmed on an approved summary.
    expect(factCheckBadgeView(summary({ unverifiedCount: 1 }))?.tone).not.toBe(
      "success",
    );
    // Partial or corrected need at least one confirmed claim.
    const noneConfirmed = {
      status: "approved_with_disclaimer",
      claimCount: 2,
      unverifiedCount: 2,
    } as const;
    expect(
      factCheckBadgeView(summary({ ...noneConfirmed, badge: "partial" }))
        ?.state,
    ).toBe("unverified");
    expect(
      factCheckBadgeView(
        summary({ ...noneConfirmed, badge: "corrected", retryCount: 1 }),
      )?.state,
    ).toBe("unverified");
  });

  it("returns null when there is no summary, and never green for a malformed one", () => {
    expect(factCheckBadgeView(undefined)).toBeNull();
    expect(factCheckBadgeView(null)).toBeNull();
    expect(factCheckBadgeView("verified")).toBeNull();
    expect(factCheckBadgeView({})).toMatchObject({
      state: "unverified",
      tone: "neutral",
    });
    expect(
      factCheckBadgeView({
        badge: "verified",
        status: "approved",
        claimCount: "3",
      })?.tone,
    ).toBe("neutral");
  });
});

describe("factCheckBadgeView — counts must agree with each other", () => {
  it("a summary whose counts contradict each other gets a neutral chip, whatever its badge", () => {
    const inconsistent: FactCheckSummary[] = [
      // Every claim confirmed, yet one unchecked and one not covered.
      summary({ claimCount: 1, uncheckedCount: 1, uncoveredCount: 1 }),
      // More coverage entries than unchecked claims.
      summary({
        badge: "partial",
        status: "approved_with_disclaimer",
        claimCount: 3,
        unverifiedCount: 1,
        uncheckedCount: 0,
        uncoveredCount: 1,
      }),
      // More contradicted and unconfirmed claims than claims.
      summary({
        badge: "failed",
        status: "blocked",
        claimCount: 1,
        contradictionCount: 1,
        unverifiedCount: 1,
      }),
      // Counts that are not nonnegative integers.
      summary({ claimCount: 1.5 }),
      summary({ contradictionCount: -1 }),
      summary({
        badge: "partial",
        status: "approved_with_disclaimer",
        unverifiedCount: 1,
        uncheckedCount: 0.5,
      }),
    ];
    for (const s of inconsistent) {
      expect(factCheckBadgeView(s), JSON.stringify(s)).toMatchObject({
        state: "unverified",
        tone: "neutral",
      });
    }
  });

  it("never reads a missing count as 0", () => {
    expect(
      factCheckBadgeView({
        badge: "verified",
        status: "approved",
        claimCount: 1,
      }),
    ).toMatchObject({
      state: "unverified",
      tone: "neutral",
    });
    expect(
      factCheckBadgeView({
        badge: "failed",
        status: "blocked",
        claimCount: 1,
        contradictionCount: 1,
      }),
    ).toMatchObject({ state: "unverified", tone: "neutral" });
  });

  it("control: the optional unchecked / uncovered counts may be absent", () => {
    expect(factCheckBadgeView(summary())).toMatchObject({
      state: "verified",
      tone: "success",
    });
  });
});

describe("factCheckBadgeView — next to rendered system data (#1580)", () => {
  const skipped = (reason: string): FactCheckSummary =>
    summary({
      badge: "unverified",
      status: "skipped",
      reason,
      claimCount: 0,
    } as Partial<FactCheckSummary>);

  it('says only the model text was screened instead of "no figures" under a table', () => {
    for (const reason of ["no_trigger", "no_claims", "no_checkable_claims"]) {
      expect(
        factCheckBadgeView(skipped(reason), { systemData: true })?.hint,
      ).toBe("systemDataProse");
    }
  });

  it("keeps the whole-answer hints for an answer without rendered rows", () => {
    expect(factCheckBadgeView(skipped("no_trigger"))?.hint).toBe("noTrigger");
    expect(
      factCheckBadgeView(skipped("no_trigger"), { systemData: false })?.hint,
    ).toBe("noTrigger");
  });

  it("leaves checked verdicts and the incomplete-coverage hint alone", () => {
    expect(factCheckBadgeView(summary(), { systemData: true })?.hint).toBe(
      "verified",
    );
    expect(
      factCheckBadgeView(skipped("incomplete_coverage"), { systemData: true })
        ?.hint,
    ).toBe("incompleteCoverage");
  });
});
