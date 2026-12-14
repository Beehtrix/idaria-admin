# idaria Admin

Die Admin-Oberfläche von [idaria](https://github.com/byte5ai/idaria): Verwaltung, Chat und Builder. Next.js 16, React 19, Tailwind 4, next-intl (de/en).

idaria besteht aus zwei Repos:

| Repo | Inhalt |
|---|---|
| [`byte5ai/idaria`](https://github.com/byte5ai/idaria) | Core: Kernel (Middleware), eingebaute Plugins, Desktop-Shell, Deployment, Release-Pipeline |
| `byte5ai/idaria-admin` (dieses) | die Oberfläche; spricht nur über die Admin-API mit dem Kernel |

Der Core hält in `admin-ui.json` den Commit dieses Repos fest, den er ausliefert. Ein Release des Cores baut daraus das Image `ghcr.io/byte5ai/idaria-web-ui`. Eine Änderung hier erreicht Nutzer also in zwei Schritten: hier mergen, dann im Core den Pin anheben.

## Starten

Voraussetzungen: Node 26 (`.nvmrc`), npm, und ein laufender idaria-Kernel. Den Kernel liefert der Core, am einfachsten per Docker:

```bash
git clone https://github.com/byte5ai/idaria.git && cd idaria
docker compose up -d                                  # Kernel auf http://localhost:8080
docker compose logs middleware | grep "setup token"   # Token für den ersten Admin
```

Dann diese App:

```bash
git clone https://github.com/byte5ai/idaria-admin.git && cd idaria-admin
cp .env.example .env.local                            # MIDDLEWARE_URL=http://127.0.0.1:8080
npm install
npm run dev
```

Die App läuft auf `http://localhost:3400`. `MIDDLEWARE_URL` zeigt auf den Kernel, ohne `/api`. Beim ersten Aufruf führt sie durch die Ersteinrichtung (Setup-Token aus dem Log).

Für Anmeldung per OIDC und für MCP-OAuth müssen im Kernel `PUBLIC_BASE_URL`, `AUTH_REDIRECT_URI` und `MCP_OAUTH_REDIRECT_URI` auf diese App zeigen, damit die Rücksprünge hier landen. Die Anmeldung mit E-Mail und Passwort braucht das nicht.

## Mit einem Agenten aufsetzen

[AGENTS.md](AGENTS.md) beschreibt Setup, Prüfungen und Grenzen für Coding-Agenten (Claude Code liest zusätzlich [CLAUDE.md](CLAUDE.md)). Repo klonen, im Agenten öffnen und diesen Auftrag geben:

```text
Lies AGENTS.md, Abschnitt „Setup für Agenten“. Setze die Entwicklungsumgebung auf:
Kernel aus byte5ai/idaria per Docker starten, diese App dagegen starten, warten bis
beide /health-Endpunkte antworten. Nenne mir Setup-Token und URLs. Ändere keine
versionierten Dateien.
```

Der Agent braucht eine Shell mit Docker, Node 26 und git. Den ersten Admin legst du selbst im Browser an.

## Betrieb

- **Gleiche Origin.** Die Middleware hat kein CORS, die Sitzung ist ein `httpOnly`-Cookie. Die App bringt deshalb ihren eigenen Proxy mit: `/bot-api/*` geht auf `MIDDLEWARE_URL/api/*`, `/p/*` auf `MIDDLEWARE_URL/p/*`. Beide streamen in beide Richtungen und reichen Redirects und mehrere `Set-Cookie` durch.
- **Image.** `docker build --build-arg IDARIA_VERSION=sha-<8> .` baut das Standalone-Image (Node 26, `USER node`, Port 3000). Gestartet wird `node idaria-server.mjs`: Nexts `server.js` plus das Weiterreichen des Canvas-WebSockets (`/idaria-ui/canvas`) an die Middleware. Veröffentlicht wird das Image von der Release-Pipeline des Cores als `ghcr.io/byte5ai/idaria-web-ui`. `MIDDLEWARE_URL` wird pro Request gelesen, ein Image läuft also überall.
- **TLS.** Hinter TLS `WEB_UI_PUBLIC_SCHEME=https` setzen. Das steuert das `X-Forwarded-Proto` an die Middleware und damit das `Secure`-Flag der Sitzung, außerdem `wss://` und `https://` im Pairing-Deskriptor.
- **Pairing.** `/.well-known/idaria-ui` beschreibt der Desktop-App den Canvas-Socket und die Anmeldung (`IDARIA_UI_INSTANCE_NAME`, `IDARIA_UI_PUBLIC_WS_URL`). Ohne erreichbare Middleware antwortet es `503`.
- **Umgebung.** Alle Variablen, die die App liest, stehen mit Erklärung in [.env.example](.env.example).
- **Healthcheck.** `GET /health` antwortet ohne Sitzung.

## Aufbau

Regeln, Struktur und Routen stehen in [CLAUDE.md](CLAUDE.md). Der Baukasten ist in [src/components/ui/README.md](src/components/ui/README.md) beschrieben.

- `design/tokens.json` und `design/design-system.md` kommen aus dem Designsystem. `npm run tokens` erzeugt daraus `src/app/tokens.css`.
- `design/boards/` enthält jedes Board als statische TSX-Referenz, erzeugt von `scripts/board-to-tsx.py`. Im Dev-Server zeigt `/design-preview/<board>` das Board, `/design-kit/<board>` die Muster aus dem Baukasten nachgestellt.
- `src/lib/core/` ist die typisierte API-Schicht, übernommen aus der früheren Oberfläche im Core (`web-ui/app/_lib`, dort bis v0.245.1). Ändert sich die Admin-API im Core, muss diese Schicht nachgezogen werden.

## Prüfen

```bash
npm run typecheck
npm run lint
npm test
npm run i18n:check
npm run build
```

CI (`.github/workflows/ci.yml`) führt dieselben Schritte aus und baut das Docker-Image, ohne es zu veröffentlichen.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Der Core liegt unter [byte5ai/idaria](https://github.com/byte5ai/idaria).
