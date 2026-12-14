// @ts-check
/**
 * ICU-argument and rich-tag parity of one message across locales (core
 * WUI-23): the German source and its translation must name the same
 * arguments with the same type (`{count, plural, …}`, `{name}`) and the same
 * rich tags (`<b>…</b>`), or the translation renders a raw placeholder or
 * drops a link. A small reader of the ICU MessageFormat syntax next-intl
 * uses; no dependency.
 */

const SELECT_TYPES = new Set(["plural", "selectordinal", "select"]);
// The runtime's whitespace (Unicode White_Space as FormatJS lists it): not
// JavaScript's `\s`, which lacks U+0085 and adds U+00A0 and others.
const SPACE = "[\\t-\\r \\u0085\\u200E\\u200F\\u2028\\u2029]";
const SPACE_RE = new RegExp(`^${SPACE}$`, "u");
const TRIM_RE = new RegExp(`^${SPACE}+|${SPACE}+$`, "gu");
// The runtime's tag name: an ASCII letter, then the custom-element name
// characters (dots and most non-ASCII letters included).
const TAG_RE = new RegExp(
  String.raw`^<(\/?)([A-Za-z](?:[-.0-9_A-Za-z\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u203F\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]|\u200C|\u200D)*)${SPACE}*(\/?)>`,
  "u",
);
// What a `'` quotes; `#` only inside a plural or selectordinal option.
const QUOTABLE = new Set(["{", "}", "<", ">"]);
const POUND_TYPES = new Set(["plural", "selectordinal"]);

/**
 * @typedef {{ args: Set<string>, tags: Set<string>, errors: string[] }} Shape
 */

/**
 * The arguments (`name:type`, type empty for a plain `{name}`) and rich tags
 * of a message, with what could not be read.
 * @param {string} text
 * @returns {Shape}
 */
export function messageShape(text) {
  /** @type {Shape} */
  const shape = { args: new Set(), tags: new Set(), errors: [] };
  /** Opening tags; one counts once its closing tag is seen too. */
  const opened = new Set();
  let at = 0;

  /** @param {string} message */
  const fail = (message) => {
    shape.errors.push(`${message} at ${String(at)}`);
    at = text.length;
  };

  const skipSpace = () => {
    while (at < text.length && SPACE_RE.test(text[at] ?? "")) at += 1;
  };

  /** Reads up to (not including) one of `stops`. @param {string} stops */
  const word = (stops) => {
    const start = at;
    while (at < text.length && !stops.includes(text[at] ?? "")) at += 1;
    return text.slice(start, at).replace(TRIM_RE, "");
  };

  /** An argument after its `{`, up to and including its `}`. */
  const argument = () => {
    const name = word(",{}");
    if (text[at] === "{") return fail(`"{" inside argument "${name}"`);
    if (at >= text.length) return fail(`unclosed argument "${name}"`);
    if (!name) return fail("argument without a name");
    if (text[at] === "}") {
      at += 1;
      shape.args.add(`${name}:`);
      return undefined;
    }
    at += 1; // ","
    const type = word(",{}");
    if (text[at] === "{") return fail(`"{" inside the type of "${name}"`);
    shape.args.add(`${name}:${type}`);
    if (at >= text.length) return fail(`unclosed argument "${name}"`);
    if (text[at] === "}") {
      at += 1;
      return undefined;
    }
    at += 1; // ","
    if (!SELECT_TYPES.has(type)) return style(name);
    for (;;) {
      skipSpace();
      if (text[at] === "}") {
        at += 1;
        return undefined;
      }
      const selector = word("{}");
      if (text[at] !== "{" || !selector) {
        return fail(`option of "${name}" without a message`);
      }
      at += 1;
      body(true, type);
      if (text[at - 1] !== "}") return fail(`unclosed option of "${name}"`);
    }
  };

  /**
   * A style (`number, ::currency/EUR`) up to and including the brace that
   * closes its argument; a quoted span hides its braces.
   * @param {string} name
   */
  const style = (name) => {
    let depth = 1;
    while (at < text.length && depth > 0) {
      if (text[at] === "'") {
        const end = text.indexOf("'", at + 1);
        if (end === -1) return fail(`unclosed quote in "${name}"`);
        at = end;
      }
      if (text[at] === "{") depth += 1;
      if (text[at] === "}") depth -= 1;
      at += 1;
    }
    if (depth > 0) fail(`unclosed argument "${name}"`);
    return undefined;
  };

  /** A quoted span from its `'`; `''` inside it is an apostrophe. */
  const quoted = () => {
    at += 1;
    while (at < text.length) {
      if (text[at] === "'" && text[at + 1] === "'") at += 2;
      else if (text[at] === "'") {
        at += 1;
        return;
      } else at += 1;
    }
  };

  /** A `<` in text: a tag, or a plain character. */
  const tagAt = () => {
    const tag = TAG_RE.exec(text.slice(at));
    if (!tag) {
      at += 1;
      return;
    }
    const name = tag[2] ?? "";
    // `</b>` closes a rich tag. A lone `<scope>` and a self-closing `<b/>` are
    // text: the FormatJS reader keeps `<b/>` as a literal.
    if (tag[1]) shape.tags.add(name);
    else if (!tag[3]) opened.add(name);
    at += tag[0].length;
  };

  /**
   * A message body; nested ones end after their closing `}`.
   * @param {boolean} nested @param {string} [type] the enclosing argument's
   */
  const body = (nested, type = "") => {
    /** @param {string | undefined} next */
    const quotes = (next) =>
      next !== undefined &&
      (QUOTABLE.has(next) || (next === "#" && POUND_TYPES.has(type)));
    while (at < text.length) {
      const char = text[at];
      if (char === "'") {
        const next = text[at + 1];
        if (next === "'") {
          at += 2;
        } else if (quotes(next)) {
          quoted();
        } else {
          at += 1;
        }
      } else if (char === "{") {
        at += 1;
        argument();
      } else if (char === "}") {
        if (!nested) return fail("unmatched }");
        at += 1;
        return undefined;
      } else if (char === "<") {
        tagAt();
      } else {
        at += 1;
      }
    }
    if (nested) fail("unclosed option");
    return undefined;
  };

  body(false);
  for (const name of shape.tags) {
    if (!opened.has(name)) {
      shape.errors.push(`</${name}> closes no tag`);
    }
  }
  return shape;
}

/**
 * What differs between the source message and a translation, as lines; empty
 * when both name the same arguments and tags.
 * @param {string} source
 * @param {string} translation
 * @returns {string[]}
 */
export function parityProblems(source, translation) {
  const a = messageShape(source);
  const b = messageShape(translation);
  /** @type {string[]} */
  const problems = [...b.errors.map((error) => `cannot be read: ${error}`)];
  /** @param {Set<string>} from @param {Set<string>} to */
  const minus = (from, to) => [...from].filter((item) => !to.has(item)).sort();
  /** @param {string} arg */
  const show = (arg) => {
    const [name, type] = arg.split(":");
    return type ? `{${name ?? ""}, ${type}}` : `{${name ?? ""}}`;
  };
  /** Name → its explicit types (empty for a plain `{name}` only). */
  /** @param {Set<string>} args */
  const byName = (args) => {
    /** @type {Map<string, Set<string>>} */
    const map = new Map();
    for (const arg of args) {
      const [name = "", type = ""] = arg.split(":");
      const types = map.get(name) ?? new Set();
      if (type) types.add(type);
      map.set(name, types);
    }
    return map;
  };
  /** @param {string} name @param {Set<string>} types */
  const first = (name, types) => `${name}:${[...types].sort()[0] ?? ""}`;
  const sourceArgs = byName(a.args);
  const translatedArgs = byName(b.args);
  // A translation may drop a plural the source needs (`{count} more`), so
  // the type counts only where both state one.
  const missingArgs = [...sourceArgs]
    .filter(([name]) => !translatedArgs.has(name))
    .map(([name, types]) => first(name, types));
  const extraArgs = [...translatedArgs]
    .filter(([name]) => !sourceArgs.has(name))
    .map(([name, types]) => first(name, types));
  for (const [name, types] of sourceArgs) {
    const other = translatedArgs.get(name);
    if (!other || types.size === 0 || other.size === 0) continue;
    const same =
      types.size === other.size && [...types].every((type) => other.has(type));
    if (!same) {
      problems.push(
        `has ${show(first(name, other))} where the source has ${show(first(name, types))}`,
      );
    }
  }
  const missingTags = minus(a.tags, b.tags);
  const extraTags = minus(b.tags, a.tags);
  if (missingArgs.length > 0) {
    problems.push(`lacks ${missingArgs.map(show).join(", ")}`);
  }
  if (extraArgs.length > 0) {
    problems.push(`adds ${extraArgs.map(show).join(", ")}`);
  }
  if (missingTags.length > 0) {
    problems.push(`lacks <${missingTags.join(">, <")}>`);
  }
  if (extraTags.length > 0) {
    problems.push(`adds <${extraTags.join(">, <")}>`);
  }
  return problems;
}
