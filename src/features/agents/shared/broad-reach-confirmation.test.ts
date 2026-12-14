import { describe, expect, it } from "vitest";

import { confirmationFields } from "@/lib/core/agents";

describe("confirmationFields", () => {
  it("adds nothing while the administrator has not confirmed", () => {
    expect(confirmationFields(false)).toEqual({});
    expect(confirmationFields(undefined)).toEqual({});
  });

  it("sends back the token of the refusal that was shown", () => {
    expect(confirmationFields({ token: "abc" })).toEqual({
      confirmBroadReach: true,
      confirmToken: "abc",
    });
  });

  it("confirms without a token where the kernel sent none", () => {
    expect(confirmationFields({})).toEqual({ confirmBroadReach: true });
    expect(confirmationFields(true)).toEqual({ confirmBroadReach: true });
  });
});
