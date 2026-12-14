"use client";

import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { IconButton, Mark } from "@/components/ui";
import {
  type AdminCapabilities,
  fetchAdminCapabilities,
} from "@/lib/admin-capabilities";
import { CapabilitiesProvider } from "@/lib/admin-capabilities-context";
import { initDiagnosticsCapture } from "@/lib/core/diagnostics-buffer";
import { fetchNavEntries, type NavEntryDto } from "@/lib/core/navigation";

import { AccountPanel } from "./account-panel";
import { lightForPath } from "./appearance";
import { CommandPalette } from "./command-palette";
import { ContentCone } from "./content-cone";
import { Nav } from "./nav";
import { gateByCapabilities, mergePluginEntries } from "./nav-model";
import { PageTransition } from "./page-transition";
import { ReportDialog } from "./report-dialog";
import { SessionProvider, useSession } from "./session-provider";
import { SessionWatch } from "./session-watch";
import { ShellNoticeCard, useShellNotice } from "./shell-notices";
import { useStoredAppearance } from "./use-appearance";
import { useNavCounts } from "./use-nav-counts";

function usePluginEntries(
  initial: readonly NavEntryDto[],
  refreshKey: unknown,
) {
  const locale = useLocale();
  const [entries, setEntries] = useState(initial);
  useEffect(() => {
    let cancelled = false;
    void fetchNavEntries(locale).then((next) => {
      if (!cancelled) setEntries(next);
      return next;
    });
    return () => {
      cancelled = true;
    };
  }, [locale, refreshKey]);
  return entries;
}

/**
 * ADR 0398 — refreshed on navigation like the plugin entries: plugins are
 * installed and removed while the UI is open. A failed refresh keeps the last
 * known answer rather than falling back to "not known".
 */
function useCapabilitiesState(
  initial: AdminCapabilities | null,
  refreshKey: unknown,
) {
  const [capabilities, setCapabilities] = useState(initial);
  useEffect(() => {
    let cancelled = false;
    void fetchAdminCapabilities().then((next) => {
      if (!cancelled && next) setCapabilities(next);
      return next;
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);
  return capabilities;
}

function Frame({
  initialEntries,
  initialCapabilities,
  children,
}: {
  initialEntries: readonly NavEntryDto[];
  initialCapabilities: AdminCapabilities | null;
  children: ReactNode;
}) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  const { probeCount } = useSession();
  useStoredAppearance();

  const notice = useShellNotice();

  useLayoutEffect(() => {
    document.documentElement.dataset.light = String(lightForPath(pathname));
  }, [pathname]);
  useLayoutEffect(
    () => () => {
      delete document.documentElement.dataset.light;
    },
    [],
  );

  const entries = usePluginEntries(initialEntries, pathname);
  const capabilities = useCapabilitiesState(initialCapabilities, pathname);
  const groups = useMemo(
    () => gateByCapabilities(mergePluginEntries(entries), capabilities),
    [entries, capabilities],
  );
  // After a confirmed session probe and on every page, so a dead session
  // reaches its overlay before any count runs into the 401 redirect.
  const counts = useNavCounts(`${probeCount}:${pathname}`);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const accountTrigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    initDiagnosticsCapture();
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-ground min-[820px]:flex-row">
      <header className="flex h-56 shrink-0 items-center justify-between border-b border-b-line bg-surface px-16 min-[820px]:hidden">
        <span className="inline-flex items-center gap-8 text-ink">
          <Mark size={18} />
          <span className="text-15 font-medium text-ink font-stretch-[108%]">
            idaria
          </span>
          <span className="text-15 font-light text-meta">
            {t("brand.suffix")}
          </span>
        </span>
        <IconButton
          icon={mobileOpen ? "x" : "dots"}
          label={mobileOpen ? t("button.close_nav") : t("button.open_nav")}
          aria-expanded={mobileOpen}
          aria-controls="shell-nav"
          onClick={() => setMobileOpen((open) => !open)}
        />
      </header>
      <Nav
        pathname={pathname}
        groups={groups}
        counts={counts}
        mobileOpen={mobileOpen}
        onNavigate={() => setMobileOpen(false)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenReport={() => setReportOpen(true)}
        accountTriggerRef={accountTrigger}
        notice={
          notice && (
            <div className="mb-6 hidden min-[820px]:block">
              <ShellNoticeCard notice={notice} />
            </div>
          )
        }
      />
      <div
        data-cone-stage
        className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden min-[820px]:flex-[999_1_560px]"
      >
        <ContentCone />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-x-clip overflow-y-auto px-16 pt-24 pb-64 min-[820px]:pt-32 min-[820px]:pr-40 min-[820px]:pl-288">
          <div className="min-[820px]:hidden">
            {notice && (
              <div className="mb-20">
                <ShellNoticeCard notice={notice} />
              </div>
            )}
          </div>
          <CapabilitiesProvider capabilities={capabilities}>
            <PageTransition>{children}</PageTransition>
          </CapabilitiesProvider>
        </main>
      </div>
      <SessionWatch />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        groups={groups}
      />
      <AccountPanel open={accountOpen} onClose={() => setAccountOpen(false)} />
      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} />
    </div>
  );
}

/** Everything around a page of the admin area. */
export function Shell({
  initialEntries,
  initialCapabilities,
  children,
}: {
  initialEntries: readonly NavEntryDto[];
  initialCapabilities: AdminCapabilities | null;
  children: ReactNode;
}) {
  return (
    <SessionProvider>
      <Frame
        initialEntries={initialEntries}
        initialCapabilities={initialCapabilities}
      >
        {children}
      </Frame>
    </SessionProvider>
  );
}
