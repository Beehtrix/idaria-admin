# idaria-admin

Eigenständiges Admin-Interface für die idaria Middleware. Next.js 16 (App Router), React 19, TypeScript, next-intl, Tailwind 4. Der Kernel liegt in [`byte5ai/idaria`](https://github.com/byte5ai/idaria) (im Folgenden „Core“); Setup und Auslieferung stehen in [AGENTS.md](AGENTS.md), Abschnitt „Setup für Agenten“.

## Wahrheit

- **Design 1:1.** Jeder Screen hat ein Board in `design/boards/<board>.tsx` (statische Referenz, generiert aus dem Design-Canvas). Die Klassen dort sind pixelgenau. Layout, Abstände, Farben, Texte und Reihenfolge werden übernommen, nicht neu erfunden. Keine eigenen Größen, keine Abrundungen nach Gefühl.
- Ein Board ist **Referenz, kein Import**. Nichts in `src/` importiert aus `design/`.
- Die Boards zeigen Beispieldaten (Mara Köhler, byte5-prod, Odoo …). In der App kommen alle Werte aus der API. Nie Beispieldaten aus einem Board in die App übernehmen.
- Designregeln: `design/design-system.md`. Kurzform: Licht statt Akzentfarbe. Licht ist knapp (Board `hierarchie`): Abschnitte stehen auf `surface`, nur Felder, Hinweise, Fokus, Auswahl und Dialoge auf `lit`. Jeder Screen führt mit vier Stufen: Lage, Aufmerksamkeit, Struktur, Hilfe. Farbe nur für Status. Status ist Text mit 6-px-Zeichen, nie ein Badge. Keine Spinner: Skeleton, wo die Form bekannt ist; Agent-Punkt nur, wo idaria denkt; technische Jobs zeigen die Kette mit Strahl. Der Kegel steht im leeren Raum (Anmeldung und Ersteinrichtung mit Partikeln, leere Bereiche statisch) und mit eingeschalteten Effekten hinter dem Inhaltsbereich; Flächen stehen deckend davor. Trifft er den Seitentitel, wird der `ink`, außerhalb `text` (`useConeLight`). Kein anderes Element ist ein gefüllter Punkt. Keine Emoji. IDs, Slugs, Hashes, Cron-Ausdrücke in `font-mono`. Zahlen `tabular-nums`. Nie „sicher“ sagen: „keine Signale“.
- Funktionsumfang: `../admin-ui-funktionskatalog.md`. Jeder Abschnitt listet Regeln, Zustände und Endpunkte. Es muss alles abgedeckt sein, was der Katalog für den Screen nennt, auch Zustände, die das Board nicht zeigt.
- Logik-Referenz: die alte UI aus dem Core (`web-ui/app/...`, im Core-Repo bis Tag `v0.245.1`, danach entfernt) für Verhalten, Validierung und API-Reihenfolge, nie für ihr Aussehen. Maßgeblich für die API ist der Kernel selbst (`middleware/src/routes/` im Core).
- Für Ziele ohne eigenes Board: aus den Mustern (`muster-*.tsx`) und dem nächstähnlichen Screen ableiten. Gleicher Seitenaufbau, gleiche Tabellen, gleiche Formulare.

## Styling

- Tailwind mit **`--spacing: 1px`**: `gap-8` = 8 px, `h-32` = 32 px, `px-14` = 14 px. `text-13` = 13 px.
- Nur Tokens: `bg-lit`, `text-ink`, `border-line`, `rounded-panel` … Keine Hex-Werte in `src/`, keine `dark:`-Varianten. Nacht und Tag laufen über CSS-Variablen; beide müssen ohne Sonderfall funktionieren.
- Erhabene Licht-Flächen tragen `shadow-lit` (am Tag sichtbar, nachts `none`).
- Seitenbreite: Inhalte füllen `main` vollständig. Die `max-w-1200`, `max-w-1240` und `max-w-1400` der Boards werden nicht übernommen. Lesebreiten für Fließtext (`max-w-[72ch]` u. Ä.) bleiben.
- Anmeldung und Ersteinrichtung: Das Formular steht vertikal mittig auf der Seite (`EntryFrame`), abweichend vom festen Abstand oben in den Boards.
- Kontomenü: `AccountPanel` weicht bewusst vom Board `konto` ab. Zeilen mit Bezeichnung links und Wert rechts, statt eines Abschnitts pro Einstellung.
- Effekte: Kegel und Partikel hinter dem Inhalt (`ContentCone`) sind standardmäßig an, jeder kann sie im Kontomenü ausschalten. Auf Handys und Tablets (`HANDHELD_QUERY`) bleiben sie aus und lassen sich nicht einschalten, weil sie dort ruckeln; Anmeldung und Ersteinrichtung sind davon nicht betroffen. Experience (nur die schwebende Navigation über `floating-nav:`), Transparenz und die Einzelschalter für Kegel und Partikel gibt es nur in der Entwicklung (`DEV_EFFECTS` in `src/components/shell/appearance.ts`); ein Produktions-Build ignoriert ihre Cookies.
- Lichttemperatur: Die Seite bestimmt sie, nicht der Nutzer (`lightForPath` in `src/components/shell/appearance.ts`). 2700 K für Entscheidung und Aufsicht, 6500 K für Plattform und Entwicklung, sonst 4500 K. Neue Routen dort einordnen.
- Bewegung: `ease-light` (`cubic-bezier(.22,1,.36,1)`). `prefers-reduced-motion` ist global abgedeckt.
- Preflight ist aktiv, also `box-sizing: border-box`. Wo ein Board `box-content` trägt, bleibt das stehen.
- Hover und Fokus zeigen die Boards nicht. Regeln: Icon-Buttons und Menüeinträge auf `bg-lit`; Felder im Fokus `bg-lit border-ink ring-focus`.

## Struktur

```
src/app/(entry)/...      Anmeldung, Ersteinrichtung (ohne Shell)
src/app/(admin)/...      alles mit Navigation; page.tsx bleibt dünn
src/features/<bereich>/  Screens und ihre Teile (Client Components)
src/components/ui/       Baukasten aus den Mustern. Immer zuerst hier nachsehen.
src/components/shell/    Navigation, Sitzung, ⌘K, Hinweise
src/lib/core/            aus idaria-core portierte API- und Typ-Schicht. Nicht umbauen.
src/lib/use-resource.ts  Daten laden im Browser
messages/<locale>/<namespace>.json
```

Dateien und Ordner kebab-case. Komponenten PascalCase, benannte Exporte; nur `page.tsx`, `layout.tsx` & Co. haben Default-Exporte. Code-Kommentare Englisch und sparsam.

## Daten

- **Microsoft-Funktionen (ADR 0398 im Core):** Directory, Teams-Anmeldung, Teams-Identität eines Agenten und Entra-Hinweise erscheinen nur, wenn der Kernel sie meldet (`GET /api/v1/admin/capabilities`, `src/lib/admin-capabilities.ts`). Die Shell lädt die Zusammenfassung einmal (Layout, danach bei jeder Navigation) und reicht sie über `useHasCapability` weiter; Nav-Einträge tragen `requires`. Unbekannt (älterer Kernel, Fehler) heißt: alles zeigen. Ein Direktlink auf eine ausgeblendete Seite zeigt `NotSetUp` (`src/features/shared/not-set-up.tsx`).

- Alles läuft im Browser über `src/lib/core/api.ts` und die Geschwister dort (`/bot-api/*` → Middleware `/api/*`). Fehlt eine Funktion, in der neuen Feature-Datei mit derselben Form ergänzen, `src/lib/core/` nicht ändern.
- Laden: `useResource(() => api.fn(), [deps])`. Jede Datenquelle fällt einzeln aus. „Status nicht verfügbar“ ist nicht „leer“; Ersteinrichtung ist kein Fehler (Muster „Degradiert ist nicht leer“).
- Details einer Tabellenzeile öffnen sich immer direkt unter der Zeile, nie unter der Tabelle: `<Tr detail={…}>`. Eigene Detailzeilen nicht bauen.
- Fehler: `ApiError` aus `api.ts`. Darstellung über den Fehler-Baustein: was passiert ist, was zu tun ist, Sprung; Rohmeldung und Support-ID nur aufklappbar.
- Absicherung nach Folgen: vier Stufen wie in `muster-absicherung.tsx`, nie eigene Dialoge.
- Promise-Stil (byte5): `await fn().then((x) => x).catch((e) => …)`, kein großes `try/catch`.

## i18n

- next-intl, de und en. Keine Literale in Komponenten. Die deutschen Texte sind die aus dem Board, wörtlich.
- Ein Namespace pro Datei: `messages/de/plugins.json` und `messages/en/plugins.json`, immer beide. `useTranslations("plugins")`.
- Deutsch ist die Quelle. `npm run i18n:check` prüft neben Schlüsseln, dass jede Übersetzung dieselben ICU-Argumente (`{name}`, `{count, plural, …}`) und Rich-Tags (`<b>…</b>`) nennt wie der deutsche Text (`scripts/i18n-parity.mjs`). Ein Plural darf im Englischen zu `{count}` werden.
- Schlüssel: `kategorie.inhalt` in snake_case, Kategorie im Singular (`button.save`, `title.privacy_shield`, `status.not_configured`). Generisches kommt in den Namespace `global`.
- Englisch: sinngemäß, gleicher Ton. Bei Fachbegriffen hilft `web-ui/messages/en.json` aus dem Core bis Tag `v0.245.1`.
- Begriffe nach `docs/terminology.md` im Core; die Terminologie geht vor Board-Text (Agent statt Orchestrator, Standard-Ansprechpartner, Agentenlaufzeit, Verfügbarkeit …). Sonst gilt die neue Benennung aus dem Design (Nachweise, Pflege, Freigaben …).

## Routen

| Ziel | Route | Board |
|---|---|---|
| Anmelden / Ersteinrichtung | `/login`, `/setup` | login, setup |
| Dashboard | `/` | dashboard |
| Alle Agenten | `/agents/all`, `/agents/all/[slug]` (`/agents/orchestrators/*` leitet dorthin) | orchestratoren, orchestrator-charakter, orchestrator-teams, orchestrator-werkzeuge |
| Kanal-Routing | `/agents/channels` (`/agents/teams` leitet auf `/access/auth#teams`, ohne Microsoft-365-Connector auf `/access/auth`) | kanal-routing |
| Canvas (Belegschaft: Organigramm von oben nach unten, Teams als Baum mit der Leitung über ihren Mitgliedern, Agenten als Personenkarten mit Bild; „darf fragen“ als gestrichelte Linie. Erst ein gewählter Agent zeigt links seine Kanäle, Trigger und Routinen und rechts seine Systeme. `?view=connections`: Kanäle, Agenten und Systeme als Spalten. Linien ziehen verbindet; Testchats docken unten an, je Agent ein Fenster; „Belegschaft aus Prompt“ erzeugt einen Plan, den der Kernel in Schritte übersetzt, `src/features/agents/workforce-prompt/`) | `/agents/canvas` | – (abgeleitet aus workflow-designer) |
| Plugins | `/capabilities/plugins`, `/capabilities/plugins/[id]`, `/capabilities/plugins/[id]/install` | plugins, plugin-detail, plugin-installation |
| Daten deinstallierter Plugins (Inventar, Vorschau, Löschen mit eingetippter ID; ADR 0425 im Core, `src/features/plugins/plugin-data/`) | `/capabilities/plugin-data`, `/capabilities/plugin-data/[id]` | – (abgeleitet aus plugin-detail und gedaechtnis-loeschen) |
| Builder | `/capabilities/builder`, `/capabilities/builder/[id]` | builder, builder-erweitert |
| Skills (Ansichten Bibliothek und `?view=lifecycle`), MCP-Server | `/capabilities/skills`, `/capabilities/mcp` | skills, mcp-server |
| Veröffentlichte Apps (nur lesend) | `/capabilities/published-apps` | – |
| Workflows | `/flows/workflows`, `/flows/workflows/[id]` | workflows, workflow-designer |
| Freigaben, Routinen, Webhooks | `/flows/approvals`, `/flows/routines`, `/flows/routines/[id]/runs/[runId]`, `/flows/webhooks` | freigaben, routinen |
| Trigger (was Agents ungefragt tun) | `/flows/triggers` | – |
| Feldklassifizierung, Nachweise, Meldungen | `/privacy/fields`, `/privacy/evidence`, `/privacy/reports` | feldklassifizierung, nachweise |
| Wissen | `/knowledge/memories`, `/knowledge/memories/[id]`, `/knowledge/context`, `/knowledge/datasets`, `/knowledge/maintenance`, `/knowledge/topics`, `/knowledge/topics/[id]`, `/knowledge/bulk-promote` | pflege |
| Wissen (Graph, Lebenszyklus, Prioritäten) | `/knowledge/graph`, `/knowledge/lifecycle`, `/knowledge/priorities` | – |
| System | `/system/llm`, `/system/embeddings`, `/system/transcription`, `/system/storage`, `/system/usage`, `/system/platform`, `/system/update`, `/system/plugin-sources` (Tabs Plugins und MCP-Server), `/system/domains`, `/system/sandboxes`; `/system/danger-zone` leitet auf `/system/storage#memory-purge` | llm-zugang, nutzung, plattform, update, gedaechtnis-loeschen |
| Zugang | `/access/users`, `/access/users/[id]`, `/access/directory`, `/access/credentials` (Schlüsselbund), `/access/credentials/asks` (Anfragen, `?ask=`; `/admin/credentials/asks` leitet dorthin), `/access/auth` (mit Teams-Anmeldung), `/access/api-keys`, `/access/audit` | benutzer, api-keys, audit-log |
| Debug-Chat | `/workbench/chat`, erreichbar über die Bubble unten rechts (`ChatBubble`, Popover nur mit dem Chat) und ⌘K, kein Menüpunkt | debug-chat |
| Plugin-Oberflächen | `/plugin-ui/[pluginId]` | – |
| Hilfe | `/help` | – |

Rahmen: konto, sitzung, befehl, problem-melden, fehlerseiten. Navigation: ia.

## Prüfen

- `npm run typecheck`, `npx eslint <eigene Pfade>`.
- `/design-preview/<board>` zeigt jedes Board im Dev-Server (Port 3400).
- Middleware: `MIDDLEWARE_URL` in `.env.local` zeigt auf den laufenden Kernel (Standard `http://127.0.0.1:8080`, Start siehe `AGENTS.md`). Einen Kernel, den du nicht selbst gestartet hast, nicht neu starten oder beenden.
