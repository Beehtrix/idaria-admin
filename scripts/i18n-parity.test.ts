import { describe, expect, it } from "vitest";

import { messageShape, parityProblems } from "./i18n-parity.mjs";

describe("ICU argument and rich-tag parity (core WUI-23)", () => {
  it("reads arguments, nested plurals and rich tags", () => {
    const shape = messageShape(
      "{count, plural, one {# Agent von <b>{name}</b>} other {# Agenten}} am {date, date, short}",
    );
    expect([...shape.args].sort()).toEqual([
      "count:plural",
      "date:date",
      "name:",
    ]);
    expect([...shape.tags]).toEqual(["b"]);
    expect(shape.errors).toEqual([]);
  });

  it("treats quoted braces and lone angle brackets as text", () => {
    const shape = messageShape("turn:<scope>:<zeit> '{'literal'}'");
    expect(shape.args.size).toBe(0);
    expect(shape.tags.size).toBe(0);
  });

  it("passes a faithful translation", () => {
    expect(
      parityProblems(
        "{count, plural, one {# Tool} other {# Tools}} für <link>{name}</link>",
        "{count, plural, one {# tool} other {# tools}} for <link>{name}</link>",
      ),
    ).toEqual([]);
    // English may drop a plural the German source needs.
    expect(
      parityProblems("{count, plural, other {# mehr}}", "{count} more"),
    ).toEqual([]);
  });

  it("names a lost or renamed argument and a lost tag", () => {
    expect(parityProblems("Hallo {name}", "Hello {nme}")).toEqual([
      "lacks {name}",
      "adds {nme}",
    ]);
    expect(parityProblems("Siehe <link>Doku</link>", "See the docs")).toEqual([
      "lacks <link>",
    ]);
    expect(
      parityProblems("{n, select, a {A} other {B}}", "{n, plural, other {B}}"),
    ).toEqual(["has {n, plural} where the source has {n, select}"]);
  });

  it("reports a translation that cannot be read", () => {
    expect(parityProblems("Hallo {name}", "Hello {name")).toEqual([
      expect.stringContaining("cannot be read"),
      "lacks {name}",
    ]);
  });

  it("follows the FormatJS reader in edge cases", () => {
    // An opening brace inside an argument name leaves one unmatched.
    expect(messageShape("{{name}").errors).not.toEqual([]);
    // A self-closing `<link/>` is literal text, not the rich tag.
    expect(
      parityProblems("<link>Dokumentation</link>", "<link/>Documentation"),
    ).toEqual(["lacks <link>"]);
    // `''` inside a quoted span is an apostrophe, not the end of the quote.
    const quoted = messageShape("'{don''t {name}}'");
    expect(quoted.errors).toEqual([]);
    expect(quoted.args.size).toBe(0);
    // An explicit type counts even when the name also occurs plain.
    expect(
      parityProblems("{n, plural, other {{n}}}", "{n, select, other {{n}}}"),
    ).toEqual(["has {n, select} where the source has {n, plural}"]);
  });

  it("reads tag names, quotes and styles as the FormatJS runtime does", () => {
    // Tag names may hold dots and non-ASCII letters after the first letter.
    expect(parityProblems("<foo.bar>Text</foo.bar>", "Text")).toEqual([
      "lacks <foo.bar>",
    ]);
    expect(parityProblems("<bä>Text</bä>", "Text")).toEqual(["lacks <bä>"]);
    // `'` quotes `#` only inside plural or selectordinal, and never `|`.
    expect(parityProblems("'# {name}", "'# {mail}")).toEqual([
      "lacks {name}",
      "adds {mail}",
    ]);
    expect(messageShape("'| {name}").args).toEqual(new Set(["name:"]));
    expect(messageShape("{n, plural, other {'#' {x}}}").args).toEqual(
      new Set(["n:plural", "x:"]),
    );
    expect(messageShape("{n, select, other {'#' {x}}}").args.has("x:")).toBe(
      true,
    );
    // An opening brace inside an argument type leaves one unmatched.
    expect(messageShape("{n, number{}").errors).not.toEqual([]);
    // A quoted brace in a style does not open a nested one.
    expect(messageShape("{d, date, '{'}").errors).toEqual([]);
    expect(messageShape("{d, date, '{}").errors).not.toEqual([]);
  });

  it("uses the runtime's whitespace, U+0085 included", () => {
    expect(parityProblems("<b\u0085>Text</b\u0085>", "Text")).toEqual([
      "lacks <b>",
    ]);
    expect(parityProblems("{name\u0085}", "{name}")).toEqual([]);
    const plural = messageShape("{n,\u0085plural,\u0085other\u0085{{x}}}");
    expect(plural.errors).toEqual([]);
    expect(plural.args).toEqual(new Set(["n:plural", "x:"]));
  });
});
