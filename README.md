# Marp Editor

Ein Markdown-Editor für den Desktop, der aus Text sofort [Marp](https://marp.app)-Folien macht. Läuft unter macOS, Windows und Linux, ohne Konto, ohne Telemetrie und ohne Internet.

**[Neueste Version herunterladen](https://github.com/wuuf/marp_edit/releases/latest)**

## Funktionen

- Tabs, Dateiexplorer und Syntax-Highlighting für Markdown (GFM), Frontmatter, Code-Blöcke, HTML und LaTeX-Formeln
- HTML-Tags erscheinen im Editor als kurze Etiketten mit eingerückten Bereichen; den vollen Code zeigt die Zeile mit dem Cursor (*Darstellung > HTML-Tags kompakt*)
- Live-Vorschau, die dem Cursor und dem Scrollen folgt, dazu eine Folienübersicht zum Springen und Umordnen
- Design-Panel für Theme, Foliengröße, Seitenzahlen, Kopf- und Fußzeile, Farben und Hintergrundbilder, für alle Folien oder nur eine
- [Mermaid](https://mermaid.js.org)-Diagramme in Folien und Dokumenten. Flussdiagramme bearbeitest du als Bild: Kästen anhängen, verbinden, umformen, färben und gruppieren. In allen anderen Diagrammarten lassen sich Texte direkt im Bild ändern, den Rest zeigt der Code daneben
- Fünf Farbwelten, hell und dunkel
- Bilder per Drag & Drop oder aus der Zwischenablage; sie landen im Ordner `assets` neben dem Dokument
- Export nach PDF (auch mit Notizen), PowerPoint, HTML, PNG und JPEG
- Vollbild-Präsentation und Referentenansicht mit nächster Folie, Timer und Notizen
- Ungespeicherte Änderungen überstehen einen Absturz

Eigene Marp-Themes (`.css` mit `/* @theme name */`) erkennt der Editor neben dem Dokument, im geöffneten Ordner und in dessen Unterordner `themes`. Über *Datei > Theme hinzufügen* stehen sie in allen Projekten bereit.

### PowerPoint

Der Export kennt zwei Arten:

- **Bearbeitbar:** Texte, Listen, Tabellen und Bilder werden echte PowerPoint-Objekte. Formeln und Absätze mit Formeln bleiben Bilder, Verzierungen des Themes liegen im Folienhintergrund. Schriften, die PowerPoint nicht kennt, ersetzt der Export durch ähnliche, daher können Umbrüche leicht abweichen.
- **Als Bilder:** Jede Folie ist ein Bild und sieht genau aus wie die Vorschau.

### Tasten beim Präsentieren

| Taste | Wirkung |
| --- | --- |
| Pfeile, Leertaste, Bild auf/ab | Blättern |
| `B` | Schwarzer Bildschirm |
| `P` | Referentenansicht öffnen |
| `Esc` | Beenden |

## Entwicklung

Benötigt Node.js 22 oder neuer.

```bash
npm install
npm start          # bauen und starten
npm run dev        # mit Live-Reload
npm run check      # Typprüfung
npm test           # Unit-Tests
npm run test:e2e   # steuert die echte App (Linux ohne Bildschirm: xvfb-run -a npm run test:e2e)
npm run dist       # Installer für das aktuelle System nach release/
```

| Ordner | Inhalt |
| --- | --- |
| `src/main` | Electron: Fenster, Dateien, Export, Menü |
| `src/preload` | Schnittstelle zwischen Oberfläche und Electron |
| `src/renderer` | Oberfläche (Svelte, CodeMirror, Marp Core) |
| `src/shared` | Gemeinsame Typen und Pfadfunktionen |

Die Oberfläche spricht nur über `src/renderer/src/lib/platform.ts` mit Electron. Eine andere Hülle, etwa für Mobilgeräte, muss nur diese Schnittstelle bereitstellen.

Dokumente können beliebiges HTML enthalten. Die Vorschau läuft deshalb in einem abgeschotteten Frame ohne Zugriff auf die App, und Skripte aus Dokumenten werden nicht ausgeführt.

## Neue Version veröffentlichen

```bash
npm version 0.2.0 --no-git-tag-version
git commit -am "Version 0.2.0" && git push
```

Sobald auf `main` eine Versionsnummer steht, zu der es noch kein Release gibt, baut GitHub Actions die Installer, testet die fertige App auf macOS und Windows und veröffentlicht das Release. Schlägt ein Test fehl, erscheint keines.

Die Installer sind nicht mit einem Entwicklerzertifikat signiert, daher warnen macOS und Windows beim ersten Start.

## Lizenz

Ein Vibe-Coding-Projekt von Michael Graf, © 2026, unter der [Apache-2.0-Lizenz](LICENSE).
