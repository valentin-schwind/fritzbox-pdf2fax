# PDF2Fax for FRITZ!Box

Cross-platform desktop app (Windows, macOS, Linux) that sends PDFs as fax through **your own FRITZ!Box**.
No fax machine, no cloud service, no changes to the box. Open source under the MIT license.

![Main window](docs/screenshot.png)

## Download

Ready-made apps for Windows, macOS and Linux are on the [releases page](https://github.com/valentin-schwind/fritzbox-pdf2fax/releases). No programming tools needed.
The [installation guide](docs/INSTALL.md) says which file to pick and how to get past the security warning on first start.

## Features

- Form like the “Send fax” page of the FRITZ!Box: phone book, recipient, fax number, sender, sending number, date, subject, message
- Drop zone for PDFs (also PNG/JPG, several files are joined) with page preview
- **Fax view**: shows every page exactly as it arrives at the recipient (black and white, fax resolution)
- Cover page with subject and message (created automatically, can be switched off)
- Rendering as “Text (sharp)” or “Photo (dithered)” for pictures and scans
- Phone books and fax numbers are read from the FRITZ!Box
- Two-factor confirmation of the FRITZ!Box (button on the box, `*1<code>` on a phone, or authenticator app)
- Progress and result of the transmission, with the error code of the box if it fails
- The password is stored encrypted with the keychain of the operating system
- **English and German** user interface

![Fax view](docs/screenshot-fax-view.png)

## FRITZ!Box requirements

The German menu names are given in parentheses.

1. **Set up the fax function:** *Telephony › Telephony Devices › Configure New Device › Fax function*
   (*Telefonie › Telefoniegeräte › Neues Gerät einrichten › Faxfunktion*, integrated fax) and assign a fax number.
2. **A user with the permission** for voice messages, fax messages, FRITZ!App Fon and the call list
   („Sprachnachrichten, Faxnachrichten, FRITZ!App Fon und Anrufliste“) under *System › FRITZ!Box Users* (*System › FRITZ!Box-Benutzer*).
   The regular admin user has it.
3. Enter the address (default `http://fritz.box`), username and password in the app under **Settings**.

For some numbers (e.g. abroad or without an area code) the FRITZ!Box asks for an additional confirmation. The app then shows what to do.

## Language

The app starts in German on a German system and in English everywhere else. You can change this at any time under **Settings › Language / Sprache**.
The labels on the cover page use the same language. Error messages and names that come from the FRITZ!Box itself appear in the language of the box.

![German user interface](docs/screenshot-german.png)

All texts are in [`src/core/i18n.ts`](src/core/i18n.ts). Another language only needs one more block there.

## How it works

AVM offers no official fax interface (TR-064 and the REST API have no send action, CAPI over TCP is off by default).
The app therefore speaks the same protocol as the web interface of the box (`fon_devices/fax_send.lua`):

1. Log in through `login_sid.lua` (PBKDF2, MD5 for older boxes)
2. Read fax numbers, sender and phone books from the fax page
3. Precheck of the destination number, with two-factor confirmation through `twofactor.lua` if needed
4. The pages are rendered locally with pdf.js, converted to black and white at 1728 × 2287 pixels (A4, fine mode),
   encoded as an SFF document (ITU-T T.4, Modified Huffman) and uploaded to `/cgi-bin/firmwarecfg`
5. The transmission status is polled until the box reports the result

The web interface of the box allows only one picture per fax. The upload format itself takes any number of pages, which is why whole PDFs work here.

The protocol details come from the careful documentation of the MIT-licensed project
[fritzfax4u](https://github.com/c0decave/fritzfax4u) (measured on a FRITZ!Box 7590 with FRITZ!OS 8.25). Thank you!

> Note: this is an unofficial interface. A FRITZ!OS update can change it. Not affiliated with AVM.

## Development

```bash
npm install
npm start          # builds and starts the app
npm test           # unit tests (SFF encoding, box client against a simulated FRITZ!Box, translations)
npm run e2e        # starts the real app against the simulated box (on Linux with xvfb-run)
npm run dist       # installers for the current operating system in release/
```

Structure:

| Path | Content |
|---|---|
| `src/core/sff.ts` | SFF / Modified Huffman encoder and decoder |
| `src/core/raster.ts` | Conversion to black and white (threshold or Floyd–Steinberg) |
| `src/core/fritzbox.ts` | Login, fax page, precheck, 2FA, upload, status polling |
| `src/core/i18n.ts` | English and German texts |
| `src/main/` | Electron main process, settings |
| `src/renderer/` | User interface, PDF rendering with pdf.js, cover page |
| `test/mockbox.ts` | Simulated FRITZ!Box for tests |

Releases: raise the version in `package.json` and merge to `main`. GitHub Actions then builds and tests the packages for all three systems and puts them into a **draft** release. Nothing is public until you publish the draft on GitHub.

## License

MIT, see [LICENSE](LICENSE). Libraries used: Electron (MIT), pdf.js (Apache-2.0).
FRITZ! and FRITZ!Box are trademarks of AVM GmbH / FRITZ! GmbH.
