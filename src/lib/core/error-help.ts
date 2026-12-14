/**
 * OM-09 — the localized error-help catalogue.
 *
 * WHY THIS EXISTS. The middleware has no request locale: nothing there reads
 * `Accept-Language`, and `NEXT_LOCALE` never leaves the Next.js layer. Every
 * `message` it puts on an error envelope is therefore English by construction,
 * and every screen that rendered one was showing a German administrator an English
 * sentence — or, in the worst case, the raw identifier next to it
 * (`runtime.vault_unavailable: vault not wired into runtime route`).
 *
 * What the middleware *does* ship is a stable machine code. `ApiError.code`
 * (see api.ts) parses it once; this module maps it to two localized sentences:
 * `what` (what happened) and `next` (the one action that resolves it). Same
 * shape as {@link resolveSetupFieldHint} in setupFieldPattern.ts and the same
 * code-to-copy indirection as `SCAN_FAILURE_CODES` in scanFailure.ts — no
 * third pattern is invented here.
 *
 * SCOPE. The catalogue covers the codes emitted by six route files:
 * `install.ts`, `runtime.ts`, `runtimeGrants.ts`, `adminProviders.ts`,
 * `store.ts` and `adminSettings.ts`, plus the non-route codes
 * `providers.key_rejected`, `package.id_conflict_bundled` and
 * `cli_install.*`, which their services set rather than a route file, and a
 * few single codes from route files outside that set (`auth.*`,
 * `admin_users.*`, and the neutral read and request failures of #2734/#2735 listed
 * under their route files below). The rest of the middleware's codes are
 * deliberately not covered yet.
 *
 * `error-help.test.ts` checks that every listed code has de and en copy.
 * Whether the middleware still emits each code is not checked here: no test
 * in this repo reads the middleware's route files. Keep the list in step
 * with them by hand.
 */

/**
 * Every code with copy in `messages/*.json` under `errorHelp.<code>`.
 *
 * Keep alphabetical inside each family. `error-help.test.ts` fails on a
 * listed code without copy in either locale.
 */
export const ERROR_HELP_CODES = [
  // #2734, #2735 — the neutral answer to an unexpected failure: the middleware sends
  // a fixed text and keeps the cause in its log, so the copy points there.
  // agentPriorities.ts
  "agent_priorities.delete_failed",
  "agent_priorities.read_failed",
  "agent_priorities.write_failed",
  // devGraph.ts, devGraphLifecycle.ts
  "dev_graph.read_failed",
  "graph_lifecycle.read_failed",
  "graph_lifecycle.run_failed",
  // agentBuilder.ts, adminAgents.ts: the provider's or connector's answer
  "mcp_oauth_registration_failed",
  "teams_uninstall_failed",
  // adminDomains.ts
  "domains.read_failed",
  // adminEmbeddingProvider.ts
  "embeddingProvider.read_failed",
  // adminSources.ts, sourceInstall.ts
  "source_config.internal",
  "source_install.internal",
  // adminTranscriptionProvider.ts
  "transcriptionProvider.read_failed",
  // adminUpdate.ts. Not `audit_write_failed`: the update, memory purge and
  // bulk promotion screens each say in their own words what it meant there
  // (refused before it started, nothing deleted, applied without a record).
  "update_history_failed",
  // usage.ts
  "usage.dashboard_failed",
  // vaultStatus.ts
  "vault_status.read_failed",
  // admin_users.ts — single codes, not the whole file: the four password
  // policy refusals (middleware/src/auth/passwordPolicy.ts, ADR 0396). The
  // forms show their own per-reason text with the policy's real minimum
  // (features/shared/password-policy.ts); this copy is the generic fallback
  // and names no minimum, because the minimum depends on the policy mode
  // (the maximum of 1024 is the same in both).
  "admin_users.password_common",
  "admin_users.password_contains_identifier",
  "admin_users.password_too_long",
  "admin_users.password_too_short",
  // auth.ts — a sign-out the server could not record: the session is still
  // valid everywhere, and the browser kept its cookie for the retry.
  "auth.logout_revocation_failed",
  // authSetup.ts — the first-run wizard's side of the same four refusals.
  "auth.setup_password_common",
  "auth.setup_password_contains_identifier",
  "auth.setup_password_too_long",
  "auth.setup_password_too_short",
  // install.ts — the four it emits as literals, plus the eleven its handleError
  // re-emits from an InstallError thrown in plugins/installService.ts.
  "install.already_installed",
  "install.blueprint_confirmation_required",
  "install.blocked",
  "install.capability_already_provided",
  "install.has_dependents",
  "install.incompatible_core",
  "install.invalid_body",
  "install.invalid_job_id",
  "install.invalid_plugin_id",
  "install.job_not_found",
  // #2650 (ADR 0441) — an earlier installation left data the new one would
  // see (409, answered in the install dialog), or the check failed (503).
  "install.kept_data",
  "install.kept_data_unreadable",
  "install.missing_capability",
  "install.missing_dependencies",
  "install.no_schema",
  "install.not_installed",
  // #1507 — the last Privacy Shield provider under IDARIA_PRIVACY_FORCE_SHIELDED.
  "install.privacy_shield_required",
  // Spec 2042 §5.10 — a stored package with a personality or speaker of its own
  // (uploaded before the boundary existed) is not installed.
  "install.identity_declared",
  // Spec 2042 §5.10 — kind `agent` is never installed anew; a system function
  // is installed on confirmation only.
  "install.retired_kind",
  // A stored package whose manifest still uses a retired name or permission.
  "install.retired_manifest_name",
  "install.retired_permission",
  "install.system_function_confirmation_required",
  "install.unexpected",
  "install.wrong_state",
  // cli_install.* — set by startCliInstall in
  // middleware/src/platform/cliInstallService.ts and returned on the
  // install-status poll response, not on an error envelope.
  "cli_install.no_output",
  "cli_install.npm_failed",
  "cli_install.spawn_failed",
  // adminProviders.ts (+ providerCredentialVerifier.ts for key_rejected)
  "providers.apply_failed",
  // #1076 — the assignment landed and the plugin was rebuilt on it, but a
  // plugin inheriting its provider (orchestrator-extras) did not come back up.
  "providers.dependent_rebuild_failed",
  "providers.discovery_unavailable",
  "providers.invalid_request",
  "providers.key_rejected",
  "providers.model_class_unavailable",
  "providers.model_provider_mismatch",
  "providers.not_installed",
  "providers.oauth_poll_failed",
  "providers.oauth_start_failed",
  // idaria#2735 — the provider approved, storing the tokens failed.
  "providers.oauth_store_failed",
  "providers.oauth_too_many_flows",
  "providers.oauth_unsupported",
  "providers.read_failed",
  // #1076 — the assignment landed, but the plugin's own rebuild left it
  // errored. Also the row's copy for a dependent_rebuild_failed whose
  // envelope says `primaryApplied: false` (ProvidersPanel.tsx).
  "providers.rebuild_failed",
  "providers.subscription_cli_unsupported",
  "providers.tool_incompatible",
  "providers.unknown_plugin",
  "providers.unknown_provider",
  "providers.verify_failed",
  // #789 — emitted by plugins/packageUploadService.ts, not by a route file.
  // Registered in NON_ROUTE_CODES for the same reason
  // `providers.key_rejected` is: the ingest service builds the envelope and
  // routes/packages.ts + builder/installCommit.ts only forward it.
  // ADR-0407 — the ingest could not bring the kernel-capability grants in
  // line with the new version; it changed nothing.
  "package.grant_cleanup_failed",
  "package.id_conflict_bundled",
  // The compat.core check — emitted by packageUploadService.ts as well, so
  // it is registered in NON_ROUTE_CODES the same way.
  "package.incompatible_core",
  // runtime.ts
  "runtime.agent_inactive",
  // #1076 — same as providers.dependent_rebuild_failed, on the generic
  // PATCH …/config and PATCH …/secrets writes of `llm_provider`.
  "runtime.dependent_rebuild_failed",
  "runtime.empty_secrets_patch",
  // #470 C16 (#817) — a second consent change arrived for a plugin whose first
  // one is still being applied. Refused rather than queued; see
  // `consentInFlight` in middleware/src/routes/runtimeGrants.ts.
  "runtime.grants_in_flight",
  "runtime.invalid_audit_mode",
  "runtime.invalid_config",
  // #470 C16 (#817) — the unified grant-consent route. `sql_not_declared`
  // and `public_path_not_declared` are the same rule stated twice, once per
  // grant: consent is capped by what the manifest asks for, so this surface
  // can never itself be used to hand a plugin something it did not request.
  "runtime.invalid_grants",
  "runtime.invalid_id",
  // #603 (OM-17) — the `json_file` upload path. The `json_file_*` codes mirror
  // `JsonFileFailure` in `middleware/src/plugins/setupJsonFile.ts`; the two
  // spec-level ones say plainly that the fault is in the plugin, not in the
  // admin's file, because that distinction is the whole difference between
  // "try another file" and "report this".
  "runtime.invalid_json_file_body",
  "runtime.invalid_multiselect",
  // #470 C4/H1 — the public-path consent endpoint. `public_path_not_declared`
  // is the one an administrator is most likely to hit: consent is capped by what the
  // manifest asks for, so a path the plugin never declared is refused rather
  // than quietly granted.
  "runtime.invalid_public_path",
  "runtime.invalid_public_paths",
  "runtime.ledger_already_owned",
  "runtime.invalid_secrets_body",
  // ADR-0395: a TLS trust entry the kernel refused: not a certificate,
  // expired, too many, or a host the plugin does not name.
  "runtime.invalid_tls_trust",
  "runtime.json_file_bad_extract_path",
  "runtime.json_file_invalid_spec",
  "runtime.json_file_missing_value",
  "runtime.json_file_not_an_object",
  "runtime.json_file_not_json",
  "runtime.json_file_too_large",
  "runtime.json_file_unexpected_document",
  // ADR-0407 — the kernel-capability grant: capped by the declaration like
  // `public_path_not_declared`, and held in the database like the paths.
  "runtime.kernel_capabilities_unavailable",
  "runtime.kernel_capability_not_declared",
  "runtime.unknown_json_file_field",
  "runtime.no_options_provider",
  "runtime.not_active",
  "runtime.not_installed",
  "runtime.not_web_scanner",
  "runtime.options_provider_bad_shape",
  "runtime.options_provider_failed",
  "runtime.options_provider_timeout",
  "runtime.options_unavailable",
  // #2240 / ADR-0215 — a provider API key sent to the fact check's or extras'
  // own scope; the key belongs under LLM access.
  "runtime.provider_key_in_kernel_scope",
  "runtime.public_path_not_declared",
  "runtime.public_paths_unavailable",
  "runtime.sql_grants_unavailable",
  "runtime.sql_not_declared",
  "runtime.tls_trust_host_not_allowed",
  "runtime.setup_field_invalid",
  "runtime.update_failed",
  "runtime.value_not_offered",
  "runtime.vault_read_failed",
  "runtime.vault_unavailable",
  "runtime.vault_write_failed",
  // #1453 — the administrator-triggered connection check.
  "runtime.verify_failed",
  // adminSettings.ts — the three `*_key_format` codes are per-field
  // rejections inside a `settings.invalid_values` envelope (#1330/#1331).
  "settings.anthropic_key_format",
  "settings.api_key_format",
  "settings.invalid_request",
  "settings.invalid_values",
  "settings.no_valid_changes",
  "settings.openai_key_format",
  "settings.read_failed",
  "settings.vault_unavailable",
  "settings.write_failed",
  // store.ts
  "store.acknowledgement_failed",
  "store.get_failed",
  "store.invalid_id",
  "store.list_failed",
  "store.plugin_not_found",
  "store.verdict_not_found",
  "store.verdicts_unavailable",
] as const;

export type ErrorHelpCode = (typeof ERROR_HELP_CODES)[number];

export interface ErrorHelp {
  /** One sentence: what happened, in the administrator's language. */
  readonly what: string;
  /** One imperative sentence: the action that resolves it. */
  readonly next: string;
  /** In-app route that carries out `next`, when one exists. */
  readonly actionHref?: string;
}

/**
 * Codes whose fix lives on a DIFFERENT page than the one showing the error.
 *
 * Routes only — a user-facing label would be a hardcoded string in a `.ts`
 * file, which `web-ui/CLAUDE.md` forbids; the label is `errorHelp.<code>.action`
 * in the message catalogue. Deliberately sparse: a link back to the page the
 * admin is already on is noise, not help.
 */
export const ERROR_HELP_ACTIONS: Readonly<Record<string, string>> = {
  "install.not_installed": "/capabilities/plugins",
  "providers.not_installed": "/capabilities/plugins",
  "runtime.not_installed": "/capabilities/plugins",
  "store.plugin_not_found": "/capabilities/plugins",
};

const CATALOGUED = new Set<string>(ERROR_HELP_CODES);

/** Is this code one the catalogue has copy for? */
export function isErrorHelpCode(
  code: string | null | undefined,
): code is ErrorHelpCode {
  return typeof code === "string" && CATALOGUED.has(code);
}

/**
 * `what` and `next` as one sentence pair, for screens that show an error as a
 * single line. `null` when the code has no copy, same as `resolveErrorHelp`.
 */
export function errorHelpLine(
  code: string | null | undefined,
  t: (key: string) => string,
): string | null {
  const help = resolveErrorHelp(code, t);
  return help ? `${help.what} ${help.next}` : null;
}

/**
 * Resolve a middleware error code to localized help, or `null` when the code
 * is absent or not catalogued.
 *
 * Returning `null` rather than a generic sentence is deliberate: the caller
 * owns the fallback, and only the caller knows what it has left to show (a
 * `verifyError` from an older server, an HTTP status, nothing at all).
 *
 * @param code the machine code, typically `ApiError.code`
 * @param t    a translator scoped at the message ROOT — the catalogue keys are
 *   `errorHelp.<code>.what` / `.next`, and `<code>` itself contains a dot, so
 *   a namespaced translator would have to re-assemble the path anyway
 */
export function resolveErrorHelp(
  code: string | null | undefined,
  t: (key: string) => string,
): ErrorHelp | null {
  if (!isErrorHelpCode(code)) return null;
  const actionHref = ERROR_HELP_ACTIONS[code];
  return {
    what: t(`errorHelp.${code}.what`),
    next: t(`errorHelp.${code}.next`),
    ...(actionHref !== undefined ? { actionHref } : {}),
  };
}
