/** Fixed baseline for work that goes online. A reminder list, not an audit and not complete. */
export const ONLINE_SAFEGUARDS = [
  "Zugangsdaten und Schlüssel: nie im Code, nie im Browser und nie in der Versionsverwaltung; nur als geschützte Einstellung auf dem Server.",
  "Anmeldung und Zugriff: Der Server prüft bei jeder Anfrage, wer angemeldet ist und was diese Person sehen oder ändern darf – nicht nur die Oberfläche.",
  "Gespeicherte Daten: Zugriffsregeln für jede Datenablage; niemand kann fremde Einträge lesen oder ändern.",
  "Eingaben von aussen: Formulare, Adressen und hochgeladene Dateien werden auf dem Server geprüft und in der Grösse begrenzt.",
  "Verbindung: überall verschlüsselt (HTTPS), auch zu angebundenen Diensten.",
  "Fremde Bausteine: nur Pakete, die nachweislich existieren und gepflegt werden; keine erfundenen Paketnamen; bekannte Lücken vor dem Einsatz prüfen.",
  "Personendaten: nur erheben, was nötig ist; angeben, wo sie gespeichert werden und wer sie sehen kann.",
  "Fehlermeldungen und Protokolle: keine internen Details, Schlüssel oder Personendaten nach aussen.",
  "Missbrauch: Anmeldung und öffentliche Formulare gegen massenhaftes Ausprobieren begrenzen.",
  "Sicherung: Daten lassen sich nach einem Fehler wiederherstellen; die Wiederherstellung ist beschrieben.",
] as const;

export interface Specialist {
  name: string;
  when: string;
  purpose: string;
  url: string;
  state: "recommended-not-run";
  boundary: string;
}
/** Independent third-party tools. TRONM names them; it never installs or runs them. */
export const SPECIALISTS: readonly Specialist[] = [
  { name: "NVIDIA SkillSpector", when: "Bevor Sie fremde KI-Erweiterungen (Skills) installieren", purpose: "Prüft KI-Agenten-Skills auf Schwachstellen und schädliche Muster.", url: "https://github.com/NVIDIA/SkillSpector", state: "recommended-not-run", boundary: "Nur nötig, wenn Sie fremde Skills einsetzen." },
  { name: "Claude Code Security Review (Anthropic)", when: "Bei jeder Code-Änderung", purpose: "Lässt Code-Änderungen von einer KI auf Sicherheitslücken durchsehen.", url: "https://github.com/anthropics/claude-code-security-review", state: "recommended-not-run", boundary: "Sendet Code an den KI-Anbieter und braucht einen eigenen Zugang." },
  { name: "Cloudflare Security Audit Skill", when: "Wenn der Code steht", purpose: "Mehrstufige Sicherheitsprüfung des Quellcodes mit unabhängiger Gegenprüfung der Funde.", url: "https://github.com/cloudflare/security-audit-skill", state: "recommended-not-run", boundary: "Läuft in einem KI-Coding-Agenten; dieser sieht Ihren Code." },
  { name: "TruffleHog", when: "Vor jeder Veröffentlichung des Codes", purpose: "Sucht versehentlich gespeicherte Zugangsdaten, auch in älteren Ständen.", url: "https://github.com/trufflesecurity/trufflehog", state: "recommended-not-run", boundary: "Kann gefundene Zugangsdaten online gegenprüfen; Einstellung vorher ansehen." },
  { name: "Strix", when: "Wenn die Anwendung läuft, vor dem Onlinegang", purpose: "Greift die laufende Anwendung testweise an, um Lücken zu finden.", url: "https://github.com/usestrix/strix", state: "recommended-not-run", boundary: "Nur gegen eigene Systeme und Testumgebungen einsetzen." },
];

/** English wording of the same lists. The German lists above stay the original wording. */
export const ONLINE_SAFEGUARDS_EN = [
  "Credentials and keys: never in code, never in the browser and never in version control; only as a protected setting on the server.",
  "Sign-in and access: the server checks on every request who is signed in and what that person may see or change – not only the screen.",
  "Stored data: access rules for every data store; nobody can read or change someone else's entries.",
  "Input from outside: forms, addresses and uploaded files are checked on the server and limited in size.",
  "Connection: encrypted everywhere (HTTPS), also to connected services.",
  "Third-party parts: only packages that demonstrably exist and are maintained; no invented package names; check known vulnerabilities before use.",
  "Personal data: collect only what is needed; state where it is stored and who can see it.",
  "Error messages and logs: no internal details, keys or personal data to the outside.",
  "Abuse: limit sign-in and public forms against mass guessing.",
  "Backup: data can be restored after a fault; the restore is described.",
] as const;
export const SPECIALISTS_EN: readonly Specialist[] = [
  { name: "NVIDIA SkillSpector", when: "Before you install third-party AI extensions (skills)", purpose: "Checks AI agent skills for weaknesses and harmful patterns.", url: "https://github.com/NVIDIA/SkillSpector", state: "recommended-not-run", boundary: "Only needed if you use third-party skills." },
  { name: "Claude Code Security Review (Anthropic)", when: "With every code change", purpose: "Lets an AI look through code changes for security flaws.", url: "https://github.com/anthropics/claude-code-security-review", state: "recommended-not-run", boundary: "Sends code to the AI provider and needs its own access." },
  { name: "Cloudflare Security Audit Skill", when: "When the code is in place", purpose: "Multi-stage security review of the source code with an independent cross-check of the findings.", url: "https://github.com/cloudflare/security-audit-skill", state: "recommended-not-run", boundary: "Runs inside an AI coding agent; that agent sees your code." },
  { name: "TruffleHog", when: "Before every publication of the code", purpose: "Looks for credentials stored by mistake, also in older states.", url: "https://github.com/trufflesecurity/trufflehog", state: "recommended-not-run", boundary: "Can verify found credentials online; look at that setting first." },
  { name: "Strix", when: "When the application runs, before it goes online", purpose: "Attacks the running application as a test to find gaps.", url: "https://github.com/usestrix/strix", state: "recommended-not-run", boundary: "Use only against your own systems and test environments." },
];
export const safeguardsFor = (lang: "en" | "de"): readonly string[] => (lang === "en" ? ONLINE_SAFEGUARDS_EN : ONLINE_SAFEGUARDS);
export const specialistsFor = (lang: "en" | "de"): readonly Specialist[] => (lang === "en" ? SPECIALISTS_EN : SPECIALISTS);
