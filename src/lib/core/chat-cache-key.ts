/**
 * #2461 (core ADR-0397) — the browser chat cache belongs to one installation
 * and one account.
 *
 * `localStorage` belongs to the address, not to the installation behind it. A
 * browser that once talked to another installation at the same address kept
 * that installation's chats and pushed them into the new one. The kernel now
 * names itself (`instanceId`) and the caller (`accountId`) in the chat list,
 * and the cache lives under a key made of both. Every chat write carries the
 * installation it is meant for ({@link CHAT_INSTANCE_HEADER}); the kernel
 * refuses one meant for another installation.
 *
 * Pure helpers, no React: the hook in `chat-sessions.ts` uses them.
 */

/** The installation and account a chat cache belongs to. */
export interface ChatCacheIdentity {
  instanceId: string;
  accountId: string;
}

/** The kernel's header naming the installation a chat write is meant for. */
export const CHAT_INSTANCE_HEADER = "x-idaria-instance";

/** The cache before #2461: one per address. Read once, then removed. */
export const LEGACY_SESSIONS_KEY = "odoo-bot-chat-sessions";
export const LEGACY_ACTIVE_KEY = "odoo-bot-chat-active-id";
export const LEGACY_SCOPE_KEY = "odoo-bot-scope";

const SESSIONS_PREFIX = "idaria-chat-sessions:";
const ACTIVE_PREFIX = "idaria-chat-active-id:";

export interface ChatCacheKeys {
  sessions: string;
  active: string;
}

export function chatCacheKeys(identity: ChatCacheIdentity): ChatCacheKeys {
  const suffix = `${identity.instanceId}:${identity.accountId}`;
  return {
    sessions: `${SESSIONS_PREFIX}${suffix}`,
    active: `${ACTIVE_PREFIX}${suffix}`,
  };
}

function isIdentityPart(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 200;
}

/**
 * The identity the kernel named in a list answer, or `null` when it named
 * none (a kernel from before #2461, or no account).
 */
export function identityFromList(body: unknown): ChatCacheIdentity | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const instanceId = b["instanceId"];
  const accountId = b["accountId"];
  if (!isIdentityPart(instanceId) || !isIdentityPart(accountId)) return null;
  return { instanceId, accountId };
}

/** The fields of a cached chat these rules read. */
export interface AckedChat {
  id: string;
  /** The installation that stored this chat; absent = never acknowledged. */
  ackedBy?: string;
}

/**
 * What hydration does with a chat only the browser has. A chat the server
 * never acknowledged (its first PUT failed) is pushed: that is the catch-up.
 * One it acknowledged and no longer has was deleted, purged or lost with a
 * restore, and is dropped, never pushed back.
 */
export function localOnlyAction(chat: AckedChat): "push" | "drop" {
  return chat.ackedBy === undefined ? "push" : "drop";
}

/**
 * The pre-#2461 cache, taken over once: only chats whose id the server lists
 * for this account (it stored them, so they are acknowledged); the rest is
 * dropped without a push.
 */
export function adoptLegacyChats<T extends AckedChat>(
  legacy: readonly T[],
  serverIds: ReadonlySet<string>,
  instanceId: string,
): T[] {
  return legacy
    .filter((chat) => serverIds.has(chat.id))
    .map((chat) => ({ ...chat, ackedBy: instanceId }));
}

function isKeyedChatCache(key: string): boolean {
  return key.startsWith(SESSIONS_PREFIX) || key.startsWith(ACTIVE_PREFIX);
}

function removeKeys(storage: Storage, keep: (key: string) => boolean): void {
  try {
    const stale: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && isKeyedChatCache(key) && !keep(key)) stale.push(key);
    }
    for (const key of stale) storage.removeItem(key);
  } catch {
    /* storage blocked — nothing cached either */
  }
}

/**
 * Once an installation and account are confirmed, every other chat cache in
 * this browser goes: those of other installations (their chats are on those
 * servers, and a transcript of a replaced installation should not stay
 * readable) and, since #53, those of other accounts of this installation (a
 * shared browser keeps one person's chats, not everyone's who signed in).
 */
export function removeOtherChatCaches(
  storage: Storage,
  identity: ChatCacheIdentity,
): void {
  const own = chatCacheKeys(identity);
  removeKeys(storage, (key) => key === own.sessions || key === own.active);
}

/**
 * #53 — once the shell knows who is signed in, the chat caches of every other
 * account go, also when the chat was never opened: a session that ended
 * without the sign-out button (expiry, revocation, a closed browser) left the
 * previous account's cache behind. The account is the last key segment: the
 * session's `sub`, which `/auth/me` returns as `user.id` and the kernel's
 * chat routes key their sessions by. It is not the `users.id` (claim `uid`).
 */
export function removeOtherAccountsChatCaches(
  storage: Storage,
  accountId: string,
): void {
  if (!isIdentityPart(accountId)) return;
  removeKeys(storage, (key) => key.endsWith(`:${accountId}`));
}

/** The workflow assistant's chat (`features/flows/chat-screen`). */
export const FLOWS_CHAT_DRAFT_KEY = "idaria.flows.chat-draft";

/**
 * The event a sign-out dispatches before it clears the cache, so a mounted
 * chat store stops writing it (a pending debounced write would bring it back).
 */
export const CHAT_CACHE_RELEASE_EVENT = "idaria:chat-cache-release";

/**
 * #53 — signing out leaves no chat in this browser: every keyed cache of
 * every account, the cache from before #2461 and the workflow assistant's
 * chat go. A chat whose last write
 * never reached the server is lost with it; the browser is about to be left
 * to whoever uses it next.
 */
export function releaseChatCachesOnSignOut(target: Window = window): void {
  target.dispatchEvent(new Event(CHAT_CACHE_RELEASE_EVENT));
  let storage: Storage;
  try {
    storage = target.localStorage;
  } catch {
    return;
  }
  removeKeys(storage, () => false);
  try {
    for (const key of [
      LEGACY_SESSIONS_KEY,
      LEGACY_ACTIVE_KEY,
      LEGACY_SCOPE_KEY,
      FLOWS_CHAT_DRAFT_KEY,
    ])
      storage.removeItem(key);
  } catch {
    /* storage blocked — nothing cached either */
  }
}

const RELOAD_GUARD_KEY = "idaria-chat-instance-reload-at";
const RELOAD_GUARD_MS = 60_000;

/**
 * Whether the page may reload because the server is another installation or
 * account than its cache: at most once a minute per tab, so a server that
 * keeps answering inconsistently cannot loop the page.
 */
export function mayReloadForIdentity(
  storage: Storage,
  now: number = Date.now(),
): boolean {
  try {
    const last = Number(storage.getItem(RELOAD_GUARD_KEY) ?? "0");
    if (Number.isFinite(last) && now - last < RELOAD_GUARD_MS) return false;
    storage.setItem(RELOAD_GUARD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}
