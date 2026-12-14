// No imports: the boundaries use this while other modules may be what failed.

function serverDigest(error: unknown) {
  if (typeof error !== "object" || error === null) return null;
  if (!("digest" in error)) return null;
  const { digest } = error as { digest?: unknown };
  return typeof digest === "string" && digest.length > 0 ? digest : null;
}

// The origin is left out so that the same crash reads the same on every host.
function fingerprint(error: unknown) {
  try {
    if (!(error instanceof Error)) return String(error);
    const stack = (error.stack ?? "").replace(/https?:\/\/[^/\s)]+/g, "");
    return [error.name, error.message, stack].join("\n");
  } catch {
    return "unknown";
  }
}

// FNV-1a, 32 bit.
function hash(text: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  }
  return (value >>> 0).toString(16).padStart(8, "0");
}

/**
 * What the administrator quotes to support. Next.js sets `digest` only on errors
 * from the server, and the screens here fail in the browser, so those get a
 * hash of the error. It stays pure: re-renders show the same reference, and a
 * crash that happens again carries the same one.
 */
export function errorReference(error: unknown) {
  const digest = serverDigest(error);
  if (digest) return digest;
  const value = hash(fingerprint(error));
  return `err_${value.slice(0, 4)}-${value.slice(4)}`;
}
