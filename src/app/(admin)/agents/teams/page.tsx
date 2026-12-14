import { redirect } from "next/navigation";

import {
  fetchAdminCapabilities,
  teamsSignInHref,
} from "@/lib/admin-capabilities";

/** Merged into Anmeldeverfahren; old links keep working (ADR 0398 fallback). */
export default async function TeamsSignInPage() {
  redirect(teamsSignInHref(await fetchAdminCapabilities()));
}
