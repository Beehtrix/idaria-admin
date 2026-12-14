import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The kernel renamed its code names to the product glossary as a hard cut
 * (core PR 2978): `/api/v1/operator/*` is `/api/v1/admin/*`, and the fields,
 * values and codes below have new names with no alias. A request under an old
 * name answers 404 or is refused, so none of them may come back into `src`.
 *
 * What stays is listed in `KEPT`: names the kernel froze (stored privacy
 * evidence, the scanner of skills, the Bot Framework's own words).
 */
const SRC = path.join(process.cwd(), "src");
const SELF = path.basename(import.meta.filename);

/** Static boards of the design kit quote old screens; they call no kernel. */
const SKIPPED_DIRS = new Set(["design-kit"]);

const RETIRED: readonly (readonly [string, RegExp])[] = [
  ["route prefix /v1/operator", /\/v1\/operator\b/],
  ["route /mcp-registries", /\/mcp-registries\b/],
  ["route /mcp-orchestrators", /\/mcp-orchestrators\b/],
  ["route /channel-identities", /\/channel-identities\b/],
  ["route /persona-skills", /\/persona-skills\b/],
  ["route /subagents", /\/subagents\b/],
  ["route /archetype(s|-settings)", /\/archetypes?(-settings)?\b/],
  ["route /conductors/roles", /\/roles\/[^"`]*holders\b|conductors\/roles\b/],
  ["route /verdict/ack", /\/verdict\/ack\b/],
  ["route /delegation", /\/delegation\b/],
  ["route /user-choice", /\/user-choice\b/],
  ["route /install/registry", /\/install\/registry\b/],
  ["field archetype", /\barchetype(Id|Settings|_id|_settings)?\b/],
  ["field facilitator", /\bfacilitator(Session|_session)?s?\b/],
  ["field personaSkill", /\bpersona_?[sS]kills?\b/],
  ["field subagent", /\bsub_?[aA]gents?\b/],
  ["field privacyGuard", /\bprivacy_?[gG]uard\b/],
  ["field fastPath", /\bfast_?[pP]ath\b/],
  ["field userChoice", /\buser_?[cC]hoice\b/],
  ["field delegation", /\bdelegation(Mode|_mode)?\b/],
  ["field ackedBy / ackedAt / ackStale", /\b(ackedAt|ackStale|ack_stale)\b/],
  ["field channelIdentity (of an agent)", /\bown_identity(_channels|_send)?\b/],
  ["field conversationId", /\bconversation(Id|_id)\b/],
  ["plugin kind extension / system-module", /"(extension|system-module)"/],
  ["value force_guarded", /\bforce_guarded\b|FORCE_GUARDED/],
  ["principal role:", /["`]role:/],
];

/** Names that contain a retired word and are still what the kernel says. */
const KEPT: readonly RegExp[] = [
  // The agent's tool keeps its id; only the UI's own names say "clarifying question".
  /\bask_user_choice\b/g,
  // The moderator's plugin keeps its package id.
  /@idaria\/agent-facilitator\b/g,
  // The retired plugin kinds, named in prose where a refusal is explained.
  /`(extension|system-module|archetype)`/g,
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) ? [] : sourceFiles(full);
    }
    return /\.(ts|tsx)$/.test(entry.name) && entry.name !== SELF ? [full] : [];
  });
}

describe("glossary code names", () => {
  const files = sourceFiles(SRC).map((file) => ({
    file: path.relative(process.cwd(), file),
    lines: readFileSync(file, "utf8").split("\n"),
  }));

  it("reads the sources", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it.each(RETIRED)("no source uses the retired %s", (_name, pattern) => {
    const hits = files.flatMap(({ file, lines }) =>
      lines.flatMap((line, index) => {
        const cleaned = KEPT.reduce(
          (text, kept) => text.replace(kept, ""),
          line,
        );
        return pattern.test(cleaned)
          ? [`${file}:${index + 1}: ${line.trim()}`]
          : [];
      }),
    );
    expect(hits).toEqual([]);
  });
});
