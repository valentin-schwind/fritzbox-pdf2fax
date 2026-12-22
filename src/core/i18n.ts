/**
 * All user-visible texts in English and German. The main process and the renderer each bundle
 * their own copy, so both call setLocale() when the language changes.
 *
 * To add a language: copy the `de` block, translate it and add it to `MESSAGES` and
 * `LANGUAGE_NAMES`. The type checker reports missing texts.
 */
const pagesEn = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
const pagesDe = (n: number) => `${n} Seite${n === 1 ? "" : "n"}`;

const en = {
  dateLocale: "en-GB",
  appTitle: "PDF2Fax for FRITZ!Box",

  // form
  sendFax: "Send fax",
  settings: "Settings",
  phonebook: "Phone book",
  manualEntry: "Manual entry",
  to: "To",
  toHint: "Name of the recipient",
  faxNumber: "Fax number",
  faxNumberHint: "e.g. 030 1234567",
  sender: "Sender",
  senderHint: "Name and address",
  sendWith: "Send from",
  connectFirst: "– connect first –",
  noFaxNumber: "– no fax number set up –",
  date: "Date",
  subject: "Subject",
  text: "Message",
  textHint: "Message for the cover page (optional)",
  coverOption: "Add a cover page with subject and message",
  mode: "Rendering",
  modeText: "Text (sharp)",
  modePhoto: "Photo (dithered)",

  // documents and preview
  dropHere: "Drop a PDF here",
  or: "or",
  chooseFile: "choose a file",
  dropHint: "PDF, PNG or JPG · several files are sent one after the other",
  original: "Original",
  faxView: "Fax view",
  noDocument: "No document yet. Without a PDF only the cover page is sent.",
  pagePreview: "Page preview",
  remove: "Remove",
  coverPage: "Cover page",
  page: (n: number) => `Page ${n}`,
  fileChip: (name: string, n: number) => `${name} · ${n} p.`,
  loading: (name: string) => `Loading ${name} …`,
  unsupportedFile: (name: string) => `${name}: only PDF, PNG and JPG are supported.`,
  openFailed: (name: string, why: string) => `${name} could not be opened: ${why}`,
  choosePdf: "Choose a PDF",

  // summary line
  summaryConnect: "Connect to the FRITZ!Box under “Settings” first.",
  summaryNumber: "Enter a fax number.",
  summaryReady: (n: number) => `${pagesEn(n)} ready`,
  summaryTooMany: "Note: the FRITZ!Box web interface allows 10 pages at most",

  // cover page (printed on the fax)
  coverTitle: "Fax",
  coverTo: "To",
  coverNumber: "Fax number",
  coverFrom: "From",
  coverSenderFax: "Sender fax",
  coverDate: "Date",
  coverPages: "Pages",
  coverPageCount: (n: number) => `${n} (including cover page)`,

  // connection and settings
  notConnected: "Not connected",
  connecting: "Connecting …",
  connectedTo: (host: string, user: string) => `Connected to ${host}${user ? ` as ${user}` : ""}`,
  faxNotConfigured: "The fax function of the FRITZ!Box is not set up (Telephony › Telephony Devices).",
  connectTitle: "Connect to the FRITZ!Box",
  address: "Address",
  username: "Username",
  usernameHint: "empty = last user who logged in",
  password: "Password",
  passwordHint: "FRITZ!Box password",
  passwordSaved: "saved – leave empty to keep it",
  settingsNote:
    "The FRITZ!Box user needs the permission for voice messages, fax messages, FRITZ!App Fon and the call list. The password is stored encrypted with the keychain of the operating system.",
  close: "Close",
  saveAndConnect: "Save and connect",
  certTitle: "Confirm the FRITZ!Box certificate",
  certMatches: "The fingerprint matches the FRITZ!Box",
  certConfirmFirst: "Please confirm the fingerprint.",
  certExplain: "The FRITZ!Box uses its own certificate. Check the fingerprint and confirm it.",
  connectFailed: "Connection failed.",

  // sending
  sending: "Sending fax",
  sent: "Fax sent",
  notSent: "Fax not sent",
  delivered: (n: number, number: string) => `${pagesEn(n)} delivered to ${number}.`,
  unknownError: "Unknown error.",
  cancel: "Cancel",
  tfaTitle: "Confirmation on the FRITZ!Box required",
  tfaButton: "press any button on the FRITZ!Box",
  tfaDial: (code: string) => `dial *1${code} on a phone connected to the FRITZ!Box`,
  tfaPlease: (ways: string[]) => `Please ${ways.join(" or ")}.`,
  tfaEnterCode: "Please enter the code from the authenticator app.",
  tfaCodeHint: "Code from the authenticator app",
  tfaSubmit: "Submit code",
  tfaWaiting: "Waiting for confirmation on the FRITZ!Box …",
  tfaWrongCode: "The code was not accepted.",
  stepConnection: "Checking the connection to the FRITZ!Box …",
  stepNumber: "Checking the fax number …",
  stepUpload: (n: number) => `Transferring ${pagesEn(n)} to the FRITZ!Box …`,
  stepSending: "Sending the fax …",
  statusUnavailable: "not available",
  statusDone: "done",
  statusPreparing: "preparing",
  statusDialing: "dialing",
  statusTransmitting: "transmitting",

  // errors
  errBusy: "Another fax is already being sent.",
  errUrl: (url: string) => `Invalid address: ${url}`,
  errFaxPage: "The fax page of the FRITZ!Box looks different than expected (not logged in or FRITZ!OS version not supported).",
  errTimeout: "timed out",
  errUnreachable: (host: string, why: string) => `FRITZ!Box not reachable (${host}): ${why}`,
  errCertChanged: (fp: string) => `The certificate of the FRITZ!Box has changed (${fp}). Please confirm it again in the settings.`,
  errBlocked: (s: number) => `The FRITZ!Box blocks logins for another ${s} seconds.`,
  errLogin: (wait: number) => `Login failed. Wrong username or password${wait ? ` (next attempt in ${wait} s)` : ""}.`,
  errSession: "The FRITZ!Box rejects the session.",
  errAnswer: (body: string) => `Unexpected answer from the FRITZ!Box: ${body}`,
  errFaxPageHttp: (status: number) => `The fax page answered with HTTP ${status}.`,
  errInput: "The FRITZ!Box rejected the input.",
  errUploadHttp: (status: number) => `The upload answered with HTTP ${status}.`,
  errUnknownReason: "unknown error",
  errRejected: (why: string) => `The FRITZ!Box rejected the fax: ${why}`,
  errTfaOtherSession: "Another session is confirming an action right now.",
  errTfaTooMany: "Too many attempts, the FRITZ!Box blocks confirmations for now.",
  errTfaStart: (code: string) => `The confirmation could not be started (error ${code}).`,
  errTfaDenied: "The FRITZ!Box denied the confirmation.",
  errTfaTimeout: "The confirmation on the FRITZ!Box did not arrive in time.",
  errNoNumber: "Please enter a fax number.",
  errBoxBusy: "The FRITZ!Box is already sending a fax.",
  errCancelled: "Cancelled.",
  errNotDelivered: (code: string) => `Fax not delivered (error code ${code}).`,
  errSendUnavailable: "Sending faxes is not available on the FRITZ!Box.",
  errNotStarted: "The FRITZ!Box did not start sending.",
  errNoResult: "No result from the FRITZ!Box. Please check its fax journal.",
  errUnwatched: "No longer watching. The FRITZ!Box may still send the fax.",
};

export type Messages = typeof en;

const de: Messages = {
  dateLocale: "de-DE",
  appTitle: "PDF2Fax für FRITZ!Box",

  sendFax: "Fax senden",
  settings: "Einstellungen",
  phonebook: "Telefonbuch",
  manualEntry: "Manuelle Eingabe",
  to: "An",
  toHint: "Name des Empfängers",
  faxNumber: "Faxnummer",
  faxNumberHint: "z. B. 030 1234567",
  sender: "Absender",
  senderHint: "Name und Anschrift",
  sendWith: "senden mit",
  connectFirst: "– erst verbinden –",
  noFaxNumber: "– keine Faxnummer eingerichtet –",
  date: "Datum",
  subject: "Betreff",
  text: "Text",
  textHint: "Nachricht für das Deckblatt (optional)",
  coverOption: "Deckblatt mit Betreff und Text voranstellen",
  mode: "Darstellung",
  modeText: "Text (scharf)",
  modePhoto: "Foto (gerastert)",

  dropHere: "PDF hierher ziehen",
  or: "oder",
  chooseFile: "Datei auswählen",
  dropHint: "PDF, PNG oder JPG · mehrere Dateien werden hintereinander gehängt",
  original: "Original",
  faxView: "Faxansicht",
  noDocument: "Noch kein Dokument. Ohne PDF wird nur das Deckblatt gesendet.",
  pagePreview: "Seitenvorschau",
  remove: "Entfernen",
  coverPage: "Deckblatt",
  page: (n) => `Seite ${n}`,
  fileChip: (name, n) => `${name} · ${n} S.`,
  loading: (name) => `Lade ${name} …`,
  unsupportedFile: (name) => `${name}: nur PDF, PNG oder JPG werden unterstützt.`,
  openFailed: (name, why) => `${name} konnte nicht geöffnet werden: ${why}`,
  choosePdf: "PDF auswählen",

  summaryConnect: "Erst unter „Einstellungen“ mit der FRITZ!Box verbinden.",
  summaryNumber: "Faxnummer eingeben.",
  summaryReady: (n) => `${pagesDe(n)} bereit`,
  summaryTooMany: "Hinweis: die FRITZ!Box-Oberfläche erlaubt höchstens 10 Seiten",

  coverTitle: "Telefax",
  coverTo: "An",
  coverNumber: "Faxnummer",
  coverFrom: "Von",
  coverSenderFax: "Absender-Fax",
  coverDate: "Datum",
  coverPages: "Seiten",
  coverPageCount: (n) => `${n} (inklusive Deckblatt)`,

  notConnected: "Nicht verbunden",
  connecting: "Verbinde …",
  connectedTo: (host, user) => `Verbunden mit ${host}${user ? ` als ${user}` : ""}`,
  faxNotConfigured: "Die Faxfunktion der FRITZ!Box ist nicht eingerichtet (Telefonie › Telefoniegeräte › Faxfunktion).",
  connectTitle: "FRITZ!Box verbinden",
  address: "Adresse",
  username: "Benutzername",
  usernameHint: "leer = zuletzt angemeldeter Benutzer",
  password: "Kennwort",
  passwordHint: "Kennwort der FRITZ!Box",
  passwordSaved: "gespeichert – leer lassen zum Beibehalten",
  settingsNote:
    "Der Benutzer braucht in der FRITZ!Box das Recht „Sprachnachrichten, Faxnachrichten, FRITZ!App Fon und Anrufliste“. Das Kennwort wird mit dem Schlüsselbund des Betriebssystems verschlüsselt gespeichert.",
  close: "Schließen",
  saveAndConnect: "Speichern und verbinden",
  certTitle: "Zertifikat der FRITZ!Box bestätigen",
  certMatches: "Fingerabdruck stimmt mit der FRITZ!Box überein",
  certConfirmFirst: "Bitte den Fingerabdruck bestätigen.",
  certExplain: "Die FRITZ!Box nutzt ein eigenes Zertifikat. Fingerabdruck prüfen und bestätigen.",
  connectFailed: "Verbindung fehlgeschlagen.",

  sending: "Fax wird gesendet",
  sent: "Fax gesendet",
  notSent: "Fax nicht gesendet",
  delivered: (n, number) => `${pagesDe(n)} an ${number} zugestellt.`,
  unknownError: "Unbekannter Fehler.",
  cancel: "Abbrechen",
  tfaTitle: "Bestätigung an der FRITZ!Box nötig",
  tfaButton: "eine beliebige Taste an der FRITZ!Box drücken",
  tfaDial: (code) => `an einem Telefon der FRITZ!Box *1${code} wählen`,
  tfaPlease: (ways) => `Bitte ${ways.join(" oder ")}.`,
  tfaEnterCode: "Bitte den Code aus der Authenticator-App eingeben.",
  tfaCodeHint: "Code aus der Authenticator-App",
  tfaSubmit: "Code senden",
  tfaWaiting: "Warte auf Bestätigung an der FRITZ!Box …",
  tfaWrongCode: "Der Code wurde nicht angenommen.",
  stepConnection: "Prüfe Verbindung zur FRITZ!Box …",
  stepNumber: "Prüfe Faxnummer …",
  stepUpload: (n) => `Übertrage ${pagesDe(n)} an die FRITZ!Box …`,
  stepSending: "Fax wird gesendet …",
  statusUnavailable: "nicht verfügbar",
  statusDone: "fertig",
  statusPreparing: "wird vorbereitet",
  statusDialing: "wählt",
  statusTransmitting: "überträgt",

  errBusy: "Es läuft schon ein Versand.",
  errUrl: (url) => `Ungültige Adresse: ${url}`,
  errFaxPage: "Die Faxseite der FRITZ!Box sieht anders aus als erwartet (nicht angemeldet oder FRITZ!OS nicht unterstützt).",
  errTimeout: "Zeitüberschreitung",
  errUnreachable: (host, why) => `FRITZ!Box nicht erreichbar (${host}): ${why}`,
  errCertChanged: (fp) => `Das Zertifikat der FRITZ!Box hat sich geändert (${fp}). Bitte in den Einstellungen neu bestätigen.`,
  errBlocked: (s) => `Die FRITZ!Box sperrt Anmeldungen noch ${s} Sekunden.`,
  errLogin: (wait) => `Anmeldung fehlgeschlagen. Benutzername oder Kennwort falsch${wait ? ` (nächster Versuch in ${wait} s)` : ""}.`,
  errSession: "Die FRITZ!Box lehnt die Sitzung ab.",
  errAnswer: (body) => `Unerwartete Antwort der FRITZ!Box: ${body}`,
  errFaxPageHttp: (status) => `Faxseite antwortet mit HTTP ${status}.`,
  errInput: "Die FRITZ!Box hat die Eingaben abgelehnt.",
  errUploadHttp: (status) => `Upload antwortet mit HTTP ${status}.`,
  errUnknownReason: "unbekannter Fehler",
  errRejected: (why) => `Die FRITZ!Box hat das Fax abgelehnt: ${why}`,
  errTfaOtherSession: "Eine andere Sitzung bestätigt gerade eine Aktion.",
  errTfaTooMany: "Zu viele Versuche, die FRITZ!Box sperrt die Bestätigung vorerst.",
  errTfaStart: (code) => `Bestätigung konnte nicht gestartet werden (Fehler ${code}).`,
  errTfaDenied: "Die FRITZ!Box hat die Bestätigung abgelehnt.",
  errTfaTimeout: "Die Bestätigung an der FRITZ!Box kam nicht rechtzeitig.",
  errNoNumber: "Bitte eine Faxnummer angeben.",
  errBoxBusy: "Die FRITZ!Box sendet gerade schon ein Fax.",
  errCancelled: "Abgebrochen.",
  errNotDelivered: (code) => `Fax nicht zugestellt (Fehlercode ${code}).`,
  errSendUnavailable: "Faxversand auf der FRITZ!Box nicht verfügbar.",
  errNotStarted: "Die FRITZ!Box hat den Versand nicht begonnen.",
  errNoResult: "Kein Ergebnis von der FRITZ!Box. Bitte im Faxjournal der Box nachsehen.",
  errUnwatched: "Nicht mehr beobachtet. Die FRITZ!Box sendet das Fax eventuell trotzdem.",
};

const MESSAGES = { en, de };
export type Locale = keyof typeof MESSAGES;
export const LANGUAGE_NAMES: Record<Locale, string> = { en: "English", de: "Deutsch" };

let locale: Locale = "en";

/** Best supported language for a language tag such as "de-AT"; English for everything else. */
export function toLocale(tag: string | null | undefined): Locale {
  const lang = (tag ?? "").toLowerCase().split(/[-_]/)[0];
  return Object.hasOwn(MESSAGES, lang) ? (lang as Locale) : "en";
}

export function setLocale(l: Locale): void {
  locale = l;
}

export const getLocale = (): Locale => locale;

/** Texts in the current language: `msg().sendFax`, `msg().page(3)`. */
export const msg = (): Messages => MESSAGES[locale];
