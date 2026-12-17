import { describe, expect, it } from "vitest";

import type { ToolEvent } from "@/lib/core/chat-sessions";

import {
  formatMcpInputReply,
  isMcpInputReply,
  MCP_INPUT_REPLY_PREFIX,
  parseTaskStart,
  taskLabel,
  withReturnedSteer,
} from "./chat-model";

/**
 * The kernel reads the MCP form answer out of the next user message:
 * `parseMcpInputReply` in `@idaria/orchestrator`
 * (`middleware/packages/harness-agent-runtime/src/mcp/pendingMcpInput.ts`)
 * takes `<prefix> <JSON {correlationId, inputResponses}>`. The core pins the
 * same literal in `middleware/test/mcpInputReplyContract.test.ts`. A change on
 * either side silently turns the answer into an ordinary chat message.
 */
describe("MCP input reply envelope", () => {
  it("pins the prefix literal", () => {
    expect(MCP_INPUT_REPLY_PREFIX).toBe("__mcp_input_reply__");
  });

  it("is the prefix, one space, then the JSON payload", () => {
    const envelope = formatMcpInputReply("corr-1", { token: "a b", n: "1" });
    expect(envelope).toBe(
      '__mcp_input_reply__ {"correlationId":"corr-1","inputResponses":{"token":"a b","n":"1"}}',
    );
    const payload = envelope.slice(MCP_INPUT_REPLY_PREFIX.length).trim();
    expect(JSON.parse(payload)).toEqual({
      correlationId: "corr-1",
      inputResponses: { token: "a b", n: "1" },
    });
  });

  it("recognizes an envelope and nothing else", () => {
    expect(isMcpInputReply(formatMcpInputReply("c", {}))).toBe(true);
    expect(isMcpInputReply("hello __mcp_input_reply__")).toBe(false);
  });
});

function startTool(output: string | undefined, name = "ask_research_start") {
  return { id: "t", name, input: {}, startedAt: 0, output } as ToolEvent;
}

describe("parseTaskStart", () => {
  it("parses a task_started result into a seed", () => {
    const output = JSON.stringify({
      status: "task_started",
      taskId: "t-1",
      tool: "ask_research_start",
      kind: "helper.Research",
      phase: "queued",
    });
    expect(parseTaskStart(startTool(output))).toEqual({
      taskId: "t-1",
      tool: "ask_research_start",
      kind: "helper.Research",
      phase: "queued",
    });
  });

  it("defaults the phase to queued and the tool to the call's name", () => {
    const seed = parseTaskStart(
      startTool(JSON.stringify({ status: "task_started", taskId: "t-2" })),
    );
    expect(seed?.phase).toBe("queued");
    expect(seed?.tool).toBe("ask_research_start");
  });

  it("ignores refusals, other envelopes and other tools", () => {
    expect(parseTaskStart(startTool("Error: `question` is empty."))).toBeNull();
    expect(
      parseTaskStart(
        startTool(JSON.stringify({ status: "job_started", jobId: "j" })),
      ),
    ).toBeNull();
    expect(
      parseTaskStart(
        startTool(JSON.stringify({ status: "task_started", taskId: "" })),
      ),
    ).toBeNull();
    expect(
      parseTaskStart(
        startTool(
          JSON.stringify({ status: "task_started", taskId: "t" }),
          "query_status",
        ),
      ),
    ).toBeNull();
    expect(parseTaskStart(startTool(undefined))).toBeNull();
  });

  it("labels a start tool by its task", () => {
    expect(taskLabel("ask_research_start")).toBe("research");
    expect(taskLabel("build_report_start")).toBe("build report");
  });
});

describe("withReturnedSteer", () => {
  it("puts a steer the turn did not apply back into an empty field", () => {
    expect(withReturnedSteer("", "only five points")).toBe("only five points");
    expect(withReturnedSteer("  ", "only five points")).toBe(
      "only five points",
    );
  });

  it("keeps what was typed since, after the returned steer", () => {
    expect(withReturnedSteer("and shorter", "only five points")).toBe(
      "only five points\n\nand shorter",
    );
  });
});
