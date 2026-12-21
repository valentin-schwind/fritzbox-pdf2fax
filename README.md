# PDF2Fax für FRITZ!Box

Plattformübergreifende Desktop-App (Windows, macOS, Linux), die PDFs über die **eigene FRITZ!Box** als Fax verschickt.
Kein Faxgerät, kein Cloud-Dienst, keine Änderung an der Box. Open Source unter MIT-Lizenz.

![Hauptfenster](docs/screenshot.png)

## Download

Ready-made apps for Windows, macOS and Linux are on the [releases page](https://github.com/valentin-schwind/fritzbox-pdf2fax/releases). No programming tools needed.
The [installation guide](docs/INSTALL.md) says which file to pick and how to get past the security warning on first start.

## Funktionen

- Formular wie in der FRITZ!Box-Oberfläche „Fax senden“: Telefonbuch, An, Faxnummer, Absender, senden mit, Datum, Betreff, Text
- PDF-Dropzone (auch PNG/JPG, mehrere Dateien werden aneinandergehängt) mit Seitenvorschau
- **Faxansicht**: zeigt jede Seite genau so, wie sie beim Empfänger ankommt (schwarz-weiß, Fax-Auflösung)
- Deckblatt mit Betreff und Text (wird automatisch erzeugt, abschaltbar)
- Darstellung „Text (scharf)“ oder „Foto (gerastert)“ für Bilder und Scans
- Telefonbuch und Faxnummern werden aus der FRITZ!Box gelesen
- Zwei-Faktor-Bestätigung der FRITZ!Box (Taste an der Box, `*1<code>` am Telefon oder Authenticator-App)
- Fortschritt und Ergebnis der Übertragung, Fehlercode der Box bei Fehlschlag
- Kennwort wird mit dem Schlüsselbund des Betriebssystems verschlüsselt gespeichert

## Voraussetzungen an der FRITZ!Box

1. **Faxfunktion einrichten:** *Telefonie › Telefoniegeräte › Neues Gerät einrichten › Faxfunktion* (integriertes Fax) und eine Faxnummer zuweisen.
2. **Benutzer mit Recht** „Sprachnachrichten, Faxnachrichten, FRITZ!App Fon und Anrufliste“ (*System › FRITZ!Box-Benutzer*). Der normale Admin-Benutzer hat das Recht.
3. In der App unter **Einstellungen** Adresse (Standard `http://fritz.box`), Benutzer und Kennwort eintragen.

Faxe an manche Nummern (z. B. ins Ausland oder ohne Vorwahl) muss die FRITZ!Box zusätzlich bestätigen lassen. Die App zeigt dann an, was zu tun ist.

## Wie es funktioniert

AVM bietet keine offizielle Fax-Schnittstelle (TR-064 und die REST-API haben keine Sende-Aktion, CAPI über TCP ist ab Werk aus).
Die App spricht deshalb dasselbe Protokoll wie die Weboberfläche der Box (`fon_devices/fax_send.lua`):

1. Anmeldung über `login_sid.lua` (PBKDF2, MD5 für ältere Boxen)
2. Faxnummern, Absender und Telefonbuch aus der Faxseite lesen
3. Vorabprüfung der Zielnummer, bei Bedarf Zwei-Faktor-Bestätigung über `twofactor.lua`
4. Die Seiten werden lokal mit pdf.js gerendert, in 1728 × 2287 Bildpunkte (A4, Feinmodus) schwarz-weiß umgewandelt,
   als SFF-Dokument (ITU-T T.4, Modified Huffman) kodiert und an `/cgi-bin/firmwarecfg` hochgeladen
5. Der Sendestatus wird abgefragt, bis die Box das Ergebnis meldet

Die Weboberfläche der Box erlaubt nur ein Bild pro Fax; das Upload-Format selbst nimmt beliebig viele Seiten, deshalb gehen hier ganze PDFs.

Die Protokolldetails stammen aus der sorgfältigen Dokumentation des MIT-lizenzierten Projekts
[fritzfax4u](https://github.com/c0decave/fritzfax4u) (gemessen an einer FRITZ!Box 7590 mit FRITZ!OS 8.25). Danke!

> Hinweis: Das ist eine inoffizielle Schnittstelle. Ein FRITZ!OS-Update kann sie ändern. Nicht mit AVM verbunden.

## Entwickeln

```bash
npm install
npm start          # baut und startet die App
npm test           # Unit-Tests (SFF-Kodierung, Box-Client gegen eine simulierte FRITZ!Box)
npm run e2e        # startet die echte App gegen die simulierte Box (unter Linux mit xvfb-run)
npm run dist       # Installationspakete für das aktuelle Betriebssystem nach release/
```

Aufbau:

| Pfad | Inhalt |
|---|---|
| `src/core/sff.ts` | SFF-/Modified-Huffman-Encoder und -Decoder |
| `src/core/raster.ts` | Umwandlung in Schwarz-Weiß (Schwelle oder Floyd–Steinberg) |
| `src/core/fritzbox.ts` | Anmeldung, Faxseite, Vorabprüfung, 2FA, Upload, Statusabfrage |
| `src/main/` | Electron-Hauptprozess, Einstellungen |
| `src/renderer/` | Oberfläche, PDF-Rendering mit pdf.js, Deckblatt |
| `test/mockbox.ts` | Simulierte FRITZ!Box für Tests |

Releases: pushing a tag `v*` that matches the version in `package.json` builds the packages for all three systems, tests them and puts them into a **draft** release. Nothing is public until you publish the draft on GitHub.

## Lizenz

MIT, siehe [LICENSE](LICENSE). Verwendete Bibliotheken: Electron (MIT), pdf.js (Apache-2.0).
FRITZ! und FRITZ!Box sind Marken der AVM GmbH bzw. FRITZ! GmbH.
