# opencode-scheduler

![OpenCode Scheduler – scheduled and recurring tasks for OpenCode](docs/banner.png)

[![npm version](https://img.shields.io/npm/v/%40zebrajaeger%2Fopencode-scheduler)](https://www.npmjs.com/package/@zebrajaeger/opencode-scheduler)
[![CI on main](https://github.com/zebrajaeger/opencode-scheduler/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/zebrajaeger/opencode-scheduler/actions/workflows/ci.yml)
[![MIT license](https://img.shields.io/npm/l/%40zebrajaeger%2Fopencode-scheduler)](LICENSE)
[![Declared Node engine](https://img.shields.io/node/v/%40zebrajaeger%2Fopencode-scheduler)](package.json)

[Deutsch](README.de.md) | [English](README.md)

Repository: [zebrajaeger/opencode-scheduler](https://github.com/zebrajaeger/opencode-scheduler) · [npm](https://www.npmjs.com/package/@zebrajaeger/opencode-scheduler) · [MIT](LICENSE)

<a id="deutsch"></a>
## Deutsch

Einmalige und wiederkehrende Prompts für OpenCode-Agenten – zeitlich begrenzt und immer in ihrer ursprünglichen Sitzung. Lass den Agenten später nach einem Container sehen oder regelmäßig einen Hintergrundtest prüfen, ohne die aktuelle Arbeit zu unterbrechen.

[Installation](#de-installation) · [Konfiguration](#de-konfiguration) · [Beispiele und Tools](#de-tools) · [Kompatibilität](#de-kompatibilitaet) · [Grenzen und Sicherheit](#de-grenzen) · [Entwicklung](#de-entwicklung)

<a id="de-installation"></a>
### Installation

Das Plugin ist öffentlich auf npm verfügbar. Trage es global in `~/.config/opencode/opencode.jsonc` oder projektbezogen in `opencode.jsonc` bzw. `.opencode/opencode.jsonc` ein:

```json
{
  "plugins": ["@zebrajaeger/opencode-scheduler"]
}
```

Für eine bestimmte veröffentlichte Version:

```json
{
  "plugins": ["@zebrajaeger/opencode-scheduler@0.2.1"]
}
```

OpenCode lädt das öffentliche Paket und seine Abhängigkeiten selbst herunter. Kein manuelles Klonen oder `npm install`, keine npm-Zugangsdaten erforderlich; Netzwerkzugriff bleibt nötig. Normale Konfigurationsfreigaben und Tool-Berechtigungen gelten weiterhin.

Konfiguriere das Plugin nur einmal pro effektivem Standort. Mische nicht mehrere Versionen, lokale Paketpfade und das npm-Paket derselben Plugin-Identität. Globale und projektbezogene Plugin-Arrays werden nach Priorität verarbeitet, nicht einfach gegenseitig ersetzt. Relative Pfade werden von der Konfigurationsdatei aus aufgelöst.

OpenChamber verwendet dasselbe OpenCode-Serverplugin; eine eigene Erweiterung oder ein Panel ist nicht nötig. Aktiviere es in der effektiven Konfiguration des verwendeten Servers. Starte keinen gemeinsam genutzten Dienst mit wichtiger laufender Arbeit nur für einen Installationstest neu.

<a id="de-konfiguration"></a>
### Konfiguration

Die optionalen Plugin-Standardwerte:

```json
{
  "plugins": [
    {
      "package": "@zebrajaeger/opencode-scheduler",
      "options": {
        "defaultMaxLifetimeSeconds": 3600,
        "minimumSpacingSeconds": 30
      }
    }
  ]
}
```

Zeitangaben sind ganze Sekunden. Standardmäßig endet ein Timer **eine Stunde nach seiner ursprünglichen Erstellung**, einschließlich Warte- und Ausführungszeit. Der Mindestabstand beträgt **30 Sekunden pro Sitzung über alle Timer hinweg** und kann erhöht, aber nicht unterschritten werden. Ein explizites `maxLifetimeSeconds` überschreibt den Standard.

<a id="de-tools"></a>
### Beispiele und Tools

Bitte den Agenten in normaler Sprache, beispielsweise:

- „Prüfe in zwei Minuten, ob der Container gestartet ist.“
- „Berichte alle fünf Minuten über den Teststatus, höchstens eine halbe Stunde lang.“
- „Liste meine aktiven Timer.“
- „Ändere das Prüfintervall auf zehn Minuten.“
- „Stoppe diesen Timer.“ / „Stoppe alle Timer in dieser Sitzung.“

Es sind keine zusätzlichen AGENTS.md-Anweisungen oder Slash-Befehle nötig. Temporäres Monitoring verwendet diese fünf Tools:

| Tool | Aufgabe |
| --- | --- |
| `timer_start` | Timer mit `mode` (`once` oder `repeat`), `prompt`, optionalem `label` und Zeitangaben erstellen. |
| `timer_list` | Eigene aktive Timer auflisten; keine Argumente. |
| `timer_update` | Timer über `timerId` ändern: Prompt, Label, Zeitplan oder Laufzeit. |
| `timer_stop` | Eigenen Timer über die genaue `timerId` stoppen. |
| `timer_stop_all` | Alle Timer dieser Sitzung stoppen; keine Argumente. |

`once` benötigt `delaySeconds`. `repeat` benötigt `intervalSeconds`; ohne eigene Verzögerung startet der erste Lauf nach diesem Intervall. `maxLifetimeSeconds` begrenzt die Lebensdauer. Modus und Eigentümerschaft können nicht geändert werden. Bei einer mehrdeutigen Referenz soll der Agent zuerst die Timer auflisten.

Eine reine Intervalländerung verlängert die Laufzeit **nicht**. Auch eine explizite Laufzeitänderung bleibt auf die ursprüngliche Erstellung bezogen. Timer gehören zur Sitzung, zum Projekt und zum Standort ihres Aufrufs; andere Sitzungen können sie nicht einsehen oder ändern.

Die Tools liefern JSON mit `ok` und `result`, bei Fehlern `ok: false` und `error` mit stabilem `code` und begrenzter `message`. Die Liste zeigt Zeitplan, Ablauf, Status (`scheduled`, `deferred`, `in-flight` oder deaktiviert), angenommene Läufe und den letzten Fehler. Ein angenommener Lauf bedeutet nicht, dass die nachgelagerte Aufgabe erfolgreich abgeschlossen wurde.

### Dauerhafte Automationen

Version **0.2.0** ergänzt dauerhafte Abläufe neben temporären Timern und ist auf npm veröffentlicht. Die Funktion ist **nicht im bereits veröffentlichten Paket 0.1.3 enthalten**; verwende 0.2.0 oder neuer. Siehe [Release-Nachweise (Englisch)](docs/automation-release.md).

> „Prüfe jeden Werktag um 9 Uhr Europe/Berlin meine zugeordneten offenen Pull Requests und liste direkte Links auf. Verwende einen neuen Chat namens ‚Meine Pull Requests‘.“

> „Prüfe alle 30 Minuten den Deployment-Status in dem Chat, wo das Deployment läuft.“

| | Temporärer Timer | Dauerhafte Automation |
| --- | --- | --- |
| Laufzeit | Standardmäßig eine Stunde | Bis zum Löschen |
| Neustart | Verloren | Definition und Pausenzustand bleiben |
| Ziel | Nur aufrufende Sitzung | Expliziter vorhandener/aktueller Chat, wiederverwendeter neuer Chat oder neuer Chat pro Lauf |
| Lauf abbrechen | Stoppt Sitzungstimer | Erhält den gespeicherten Zeitplan |
| Während Inaktivität verpasst | Keine Wiederherstellung | Standardmäßig überspringen; ausdrücklich `catch-up-once` |

Tools: `automation_create`, `automation_list`, `automation_update`, `automation_pause`, `automation_resume`, `automation_remove` sowie `automation_targets` für Zielchat-Kandidaten. Jeder Chat im zugehörigen Projekt/Plugin-Standort kann die Automationen verwalten; projekt-/worktreeübergreifende Ziele und Koordination mehrerer Server sind nicht unterstützt.

Erstellung benötigt `prompt`, `schedule` und `target`. Intervalle verwenden `{ "kind": "interval", "intervalSeconds": 1800 }`. Kalenderpläne verwenden `{ "kind": "cron", "expression": "0 9 * * 1-5", "timeZone": "Europe/Berlin" }`: fünf numerische Felder mit Listen/Bereichen/Schrittweiten, ohne Sekunden oder Cron-Erweiterungen. Die IANA-Zeitzone ausdrücklich angeben oder klären. Nicht existente Ortszeiten werden übersprungen, doppelte lokale Minuten nur beim ersten Auftreten ausgeführt. Intervalle behalten ihren ursprünglichen Anker; Zeitplanänderungen setzen ihn neu.

Zielmodi: `current` („hier“), `existing` mit aufgelöster `sessionID`, `new-reuse` („im neuen Chat“) und ausdrücklich `new-each-run` („jedes Mal ein neuer Chat“). Beschriebene Ziele werden einmal eindeutig aufgelöst; bei Mehrdeutigkeit fragt der Agent nach. Umbenennen, Navigation und Forks ändern die Bindung nicht. Löschen oder Verschieben des Ziels pausiert den Ablauf, ohne einen stillen Ersatzchat anzulegen. Neu zuordnen und ausdrücklich fortsetzen repariert ihn. Bestehende Chats behalten ihren Kontext; neue Chats übernehmen gespeicherte Agent-/Modellwahl und Berechtigungen, nicht den gesamten Verlauf.

Definitionen liegen im offiziellen Plugin-Speicher, **ohne eigenen Dienst**. Ausführung braucht den laufenden OpenCode-Server **und den aktiven zugehörigen Plugin-Standort**; ein geschlossenes UI-Fenster bedeutet nicht zwingend Serverende. Standard `missedPolicy: "skip"` wartet nach dem Start auf den nächsten zukünftigen Termin. Nur ausdrücklich gewünschtes `catch-up-once` holt verpasste Termine mit einem aktuellen Check nach. Bei belegter Sitzung oder Standby eines geladenen Runtime werden Termine zu einem fälligen Check zusammengefasst. Timer und Automationen teilen Sitzungssperre und Mindestabstand.

Pause/Löschen verhindert neue Übergaben, zieht bereits angenommenes Input aber nicht zurück. Ausführungsfehler pausieren den Ablauf. Nach einem Neustart bleibt ein nicht beweisbar abgeschlossener Auftrag sichtbar `unresolved`, möglicherweise dauerhaft; ein inaktiver Chat oder eine Nachricht im Verlauf beweist keinen Abschluss. Fortsetzen, Neu-Zuordnen und Löschen umgehen diese Sperre nicht. Tool-Freigaben und Anbieterzugangsdaten bleiben für unbeaufsichtigte PR-Prüfungen nötig; der Scheduler besitzt keine eigene GitHub-Integration und erteilt keine automatische Genehmigung.

**Beispiel: werktags mit einmaligem Nachholen.** Frage: „Jeden Mo–Fr um 09:00 Uhr Europe/Berlin mache hier XXXX. Verpasste Starts so bald wie möglich nachholen, aber nur einmal, nicht einmal pro ausgefallenem Termin.“ Der Agent verwendet `automation_create` mit `prompt: "XXXX"`, `schedule: { "kind": "cron", "expression": "0 9 * * 1-5", "timeZone": "Europe/Berlin" }`, `target: { "kind": "current" }` und `missedPolicy: "catch-up-once"`. Fehlen Zeitzone oder Zielchat, muss der Agent nachfragen; die Sprache legt keine Zeitzone fest.

Wurden mehrere Werktagstarts verpasst, wird bei Aktivierung des zugehörigen Runtime **ein** Nachhollauf fällig, auch am Samstag. Ein noch nicht eingereichter Nachhollauf bleibt über einen weiteren Neustart vor dem nächsten regulären Termin erhalten. Beschäftigte/ungeklärte Zielchats, gemeinsamer Mindestabstand, normale Tool-Freigaben und ungeklärte frühere Übergaben können den Start verzögern oder blockieren. Es gibt kein automatisches Starten von OpenCode und keine automatische Wiederholung fehlgeschlagener oder abgebrochener Läufe. Nach nachgewiesenem Abschluss liegt der nächste reguläre Termin in der Zukunft; einmaliges Zusammenfassen garantiert keinen exakt einmal erfolgreichen Aufgabenabschluss. Der gezielte [C01-Smoke-Ablauf (Englisch)](docs/smoke-test.md) ist getrennt von früheren Client-Nachweisen als noch nicht ausgeführt gekennzeichnet.

<a id="de-kompatibilitaet"></a>
### Chat-Nachrichten (noch nicht veröffentlicht)

Verbinde **bestehende eigenständige Chats** im selben Projekt und Verzeichnis, ohne OpenChamber. Subagenten sind für neu delegierte Aufgaben gedacht; Nachrichten verbinden bereits gewachsene Arbeitskontexte. Die Workspace-ID trennt Speichernamensräume, ist aber keine zusätzliche Zielgrenze.

Tools: `chat_targets`, `chat_send`, `chat_reply`, `chat_messages`, `chat_message`, `chat_cancel`. Beschriebene Ziele eindeutig auflösen; bei Mehrdeutigkeit nachfragen. Beispiel: `chat_send({ sessionID: "ses_backend", text: "Prüfe den v2-API-Vertrag", kind: "request", idempotencyKey: "review-v2" })`. Nach Zustellung antwortet der Empfänger mit `chat_reply({ messageID: "<request-id>", text: "Geprüft", kind: "result", outcome: "succeeded", idempotencyKey: "review-v2-result" })`; das Ziel wird automatisch abgeleitet. Rückfragen und Updates verwenden dasselbe Antworttool.

Senden wird vor Rückkehr dauerhaft gespeichert und wartet nicht auf den anderen Chat. Annahme, Zustellung, Ausführungsende und fachliches Ergebnis bleiben getrennt. Normale Queue-Zustellung erhält Verlauf, Modell, Agent, Berechtigungen und Arbeitsort. Nur Absender/Empfänger können Inhalte einsehen; nur der Absender kann vor Übergabeabsicht stornieren. Nachrichten, Timer und Automationen teilen Sitzungssperre und Mindestabstand (standardmäßig 30 Sekunden).

Ausstehende Nachrichten überleben Neustarts ohne automatischen Ablauf; abgeschlossene Historie und Idempotenzschlüssel bleiben gespeichert. Die zugehörige Runtime muss aktiv sein. Eine möglicherweise erfolgte Übergabe bleibt bis zum nachgewiesenen Ende `unresolved` und kann das Ziel unbegrenzt blockieren. Keine blinde Wiederholung oder Garantie einer exakt einmal erfolgreichen Aufgabe. Keine automatischen Antworten, neuen Chats, Freigabeumgehung, OpenCode-Starts oder projekt-/worktree-/serverübergreifende Koordination.

Grenzen: 16.384 UTF-8-Bytes pro Nachricht; Idempotenzschlüssel mit 1–128 Zeichen; 100 ausstehende Nachrichten pro Ziel, 1.000 pro Standort; Antworttiefe 16; Seiten standardmäßig 20/maximal 100. Identische Wiederholungen verwenden dieselbe ID. Siehe [Nachrichtenverträge und Verifikation (Englisch)](docs/chat-messaging.md). Isolierte Roundtrip-, Neustart-/Konkurrenz- und Downgrade-/Reaktivierungsprüfungen unter Windows x64 mit OpenCode 2.3.2 und 2.4.1 sind bestanden; zusätzlich ein Basis-Roundtrip mit 2.4.5. Nach einem Vordergrundabsturz kann normale Chat-Aktivierung nötig sein, damit der Host einen veralteten Busy-Zustand klärt; das Plugin überschreibt ihn nicht.

### Kompatibilität

- **OpenCode 2.3.2 und 2.4.1, Windows x64:** Timer-API-/Servertests bestanden, auch mit dem veröffentlichten npm-Paket 0.1.1. Persistente Automationen in 0.2.0 bestehen SDK-Verträge sowie isolierte Neustart-/Abnahmematrizen auf beiden festgelegten Versionen; sie sind nicht Teil des veröffentlichten Pakets 0.1.3.
- **OpenCode Web/Server 2.4.1 und OpenChamber Web 2.8.0, Windows x64:** Timer-Smokes und die gesonderte A01–A12-Automation-Fixture-Matrix bestanden. Fixtures bestätigen weder beliebige Sprachinterpretation noch echten PR-Provider-Zugriff; die [Automation-UI-Nachweise (Englisch)](docs/automation-ui-verification.md) dokumentieren die Grenzen.
- **OpenCode V1, andere Versionen und andere Betriebssysteme:** nicht verifiziert.
- Deklarierte Node-Anforderung: **Node.js >=22**. Das Node-Badge zeigt den Paket-Enginebereich, keine vollständige Testmatrix.

[Verifikation (Englisch)](docs/verification.md) · [Release-Nachweise (Englisch)](docs/release-verification.md) · [Smoke-Test (Englisch)](docs/smoke-test.md)

<a id="de-grenzen"></a>
### Grenzen und Sicherheit

- **Fälligkeit ist keine garantierte Antwortzeit.** Aktive Agentenarbeit und Vordergrundtools verzögern Timer. Echte Hintergrundprozesse blockieren eine ansonsten inaktive Sitzung nicht, sobald ihr startendes Tool zurückgekehrt ist. Der Agent muss ihren tatsächlichen Status mit seinen normalen Tools prüfen; verstrichene Zeit allein ist kein Nachweis.
- Temporäre Timer-Prompts gehen mit `delivery: "queue"` an die bestehende Sitzung. Verlauf, Agent, Modell, Berechtigungen und Arbeitskontext bleiben erhalten. Keine Ersatzsitzung, kein eigener LLM-Aufruf und keine Unterbrechung fremder Arbeit. Automationen verwenden dieselbe Zustellung im ausdrücklich gewählten Zielchat.
- Pro Sitzung ist höchstens eine Scheduler-Übergabe wartend oder in Ausführung. Die Sperre bleibt nach Annahme bis zur zugeordneten Zustellung und Beendigung bestehen. Nach jedem abgeschlossenen Check gilt der Mindestabstand; andere Sitzungen laufen unabhängig weiter.
- Wiederholungen haben feste Zeitfenster. Verpasste Intervalle werden zu einem Check zusammengefasst, nicht als Nachholserie abgespielt – auch nach langer Arbeit oder Standby. Der nächste Termin liegt in der Zukunft; abgelaufene Timer werden nicht neu gestartet.
- Übergabe- oder Ausführungsfehler deaktivieren den Timer statt Endlosschleifen auszulösen. Eine gültige explizite Änderung kann einen geklärten wiederkehrenden Timer reaktivieren. Unklare oder hängende Übergaben halten die Sitzungssperre konservativ; Stoppen und Neuanlegen umgehen sie nicht. Ein bereits eingereichter Einmal-Timer kann nicht neu aktiviert werden. Bei Ausfall des Event-Streams wird nicht auf Verdacht ausgeführt.
- **Nur im Arbeitsspeicher (temporäre Timer):** Unload, Reload, Serverneustart oder Prozessende verlieren alle Timer. Automation-Definitionen und Recovery liegen im offiziellen persistenten Plugin-Speicher; keine der Funktionen erzeugt einen eigenen Hintergrunddienst. Beenden räumt Timeouts, Abonnements und Registrierungen auf, ohne auf laufende Agentenarbeit zu warten.
- `session.execution.interrupted` stoppt alle Timer der unterbrochenen Sitzung. Eine normale Antwort oder der Wechsel zu einem anderen Chat tut das nicht. Nicht angezeigte Sitzungen können weiterlaufen. Löschen entfernt ihre Timer; beim Umzug in ein anderes Projekt/Worktree müssen sie am Ziel neu erstellt werden. Forks erben keine Timer.
- **Berechtigungen bleiben bestehen.** Ein geplanter Prompt kann an einer nötigen Tool-Freigabe warten. Das Plugin erteilt keine automatische Genehmigung; unbeaufsichtigte Planung garantiert keine unbeaufsichtigte Ausführung.
- **Bereits angenommenes OpenCode-Input lässt sich nicht zuverlässig zurückziehen.** Stop, Ablauf, Unterbrechung und Unload verhindern neue lokale Übergaben, aber ein bereits eingereichter Prompt kann trotzdem laufen, auch nach Reload. Das Plugin unterbricht nicht die ganze Sitzung, um einen Monitoring-Prompt zu entfernen.
- Eigentümerschaft und Serialisierung gelten innerhalb eines Servers und Plugin-Standorts. Getrennte Serverprozesse koordinieren ihre Timer nicht.

<a id="de-entwicklung"></a>
### Entwicklerdokumentation

Für die Entwicklung Node.js >=22 und npm verwenden:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

Diese Befehle veröffentlichen nichts. Der Build erzeugt den ESM-Einstieg `dist/index.js` und Deklarationen. Für eine lokale Installation nach dem Build den absoluten **Paketordner**, nicht eine einzelne kompilierte Datei konfigurieren:

```json
{
  "plugins": ["C:/ws.inc/opencode-scheduler"]
}
```

Unbeobachtete lokale Abhängigkeiten können einen OpenCode-Neustart erfordern; dadurch gehen die In-Memory-Timer verloren. Verwende eine isolierte Testinstanz.

Architektur: Ein standortlokaler Scheduler hält Timer und eine Übergabesperre pro Sitzung. Ein nächster Deadline-Timeout mit begrenzten Acknowledgement-Watchdogs ersetzt eine asynchrone `setInterval`-Schleife. Ein dünner Host-Adapter liest den Sitzungszustand und verwendet die offizielle Session-API.

[Entwicklung und API-Nachweise (Englisch)](docs/development.md) · [Szenario-Audit (Englisch)](docs/scenario-audit.md) · [Release-Anleitung (Englisch)](docs/releasing.md)

Lizenz: [MIT](LICENSE). Diese Repository-README aktualisiert bereits veröffentlichte npm-Versionen nicht; dafür ist ein gesondert freigegebener neuer Release nötig.
