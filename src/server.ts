import { sendGreetings } from './services/greetings.js';
import { ensureMwServices } from './services/garage-mw.js';
import { ensureMwSchedule2026 } from './services/garage-mw-schedule.js';
import { ensurePlaneggGlass } from './services/planegg-glass.js';
import { serve } from '@hono/node-server';
import { LocalArchiveStore } from './archive/store.js';
import { loadEnv } from './config/env.js';
import { createSql } from './db/client.js';
import { createGreetingMailer, createMailer } from './mail/mailer.js';
import { configureAuthAdmin } from './services/auth-users.js';
import { autoFetch } from './services/bank-feed.js';
import { applyDueHours } from './services/employee-hours.js';
import { autoConfirmPlanned } from './services/time.js';
import { sendDailyReminders } from './services/reminders.js';
import { watch } from './services/watchdog.js';
import { schoolLeave } from './services/school-leave.js';
import { replicate } from './services/archive-replica.js';
import { runPushNotifier } from './services/push.js';
import { createApp } from './web/app.js';
import { syncExitReturnTasks } from './services/exit-returns.js';
import { syncEndedServices } from './services/masterdata.js';
import { resyncAutoAllocations } from './services/cost-centers.js';
import { refreshStaleBudgets } from './services/budget.js';
import { todayBerlin } from './domain/invoice/calc.js';

const env = loadEnv();
const sql = createSql(env.DATABASE_URL);
// In Supabase: Konten über die Auth-Admin-API anlegen (Service-Key bleibt auf dem Server)
if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
  configureAuthAdmin({ url: env.SUPABASE_URL, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY });
}
const app = createApp({
  sql,
  env,
  archive: new LocalArchiveStore(env.ARCHIVE_DIR),
  mailer: createMailer(env),
});

// Im Container (HOST=0.0.0.0) von außen erreichbar, sonst nur lokal
const hostname = process.env.HOST ?? '127.0.0.1';
serve({ fetch: app.fetch, port: env.PORT, hostname }, (info) => {
  console.log(`Viva-Deluxe App (${env.APP_ENV}) läuft auf http://${hostname}:${info.port}`);
  if (!env.SMTP_HOST) console.log('Hinweis: kein SMTP-Zugang – Mailversand ist abgeschaltet.');
  if (env.MAIL_TEST_RECIPIENT) console.log(`Mailversand nur an Testadresse: ${env.MAIL_TEST_RECIPIENT}`);
});

// Wochenstunden mit „gültig ab“ in der Zukunft: am Stichtag übernehmen (beim Start und stündlich)
const dueHours = () => applyDueHours(sql).catch((e) => console.error('Wochenstunden übernehmen:', e));
void dueHours();
setInterval(dueHours, 60 * 60 * 1000).unref();

// Eingangsrechnungen, deren automatische Kostenzuordnung nicht aufgeht, einmal beim Start neu verteilen
setTimeout(
  () =>
    void resyncAutoAllocations(sql)
      .then((n) => n && console.log(`Kostenzuordnung nachgezogen: ${n} Eingangsrechnungen`))
      .catch((e) => console.error('Kostenzuordnung nachziehen:', e)),
  45_000,
).unref();

// Leistungen mit Ende: nach dem Ende automatisch inaktiv (beim Start und stündlich)
const endedServices = () =>
  syncEndedServices(sql)
    .then(
      (r) =>
        r.deactivated + r.reactivated &&
        console.log(`Leistungen nach Ende: ${r.deactivated} inaktiv, ${r.reactivated} wieder aktiv`),
    )
    .catch((e) => console.error('Leistungen nach Ende:', e));
setTimeout(endedServices, 30_000).unref();
setInterval(endedServices, 60 * 60 * 1000).unref();

// Austritt in Sicht, Arbeitskleidung/Schlüssel noch nicht zurück → Aufgabe (stündlich)
const exitReturns = () => syncExitReturnTasks(sql).catch((e) => console.error('Austritt-Rückgabe:', e));
setTimeout(exitReturns, 45_000).unref();
setInterval(exitReturns, 60 * 60 * 1000).unref();

// Budgetplanung: Entwürfe neu rechnen, wenn neue Kunden/Leistungen/Einsätze dazukamen (stündlich)
const budgets = () =>
  refreshStaleBudgets(sql, Number(todayBerlin().slice(0, 4)))
    .then((n) => n && console.log(`Budget neu berechnet: ${n}`))
    .catch((e) => console.error('Budget neu berechnen:', e));
setTimeout(budgets, 120_000).unref();
setInterval(budgets, 60 * 60 * 1000).unref();

// „Soll als Ist nach N Tagen“ (Zeiterfassung → Einstellungen): stündlich prüfen
const autoIst = () =>
  autoConfirmPlanned(sql)
    .then((n) => n && console.log(`Plan als Ist automatisch: ${n} Zeit(en)`))
    .catch((e) => console.error('Plan als Ist automatisch:', e));
setTimeout(autoIst, 60_000).unref();
setInterval(autoIst, 60 * 60 * 1000).unref();

// Münchner Wohnen: Tiefgaragen-Leistungen einmalig anlegen (Ahmed 17.10.)
setTimeout(
  () =>
    ensureMwServices(sql)
      .then(
        (r) =>
          r && console.log(`Leistungen Münchner Wohnen: ${r.created} angelegt, ${r.skipped} TG übersprungen`),
      )
      // danach Termine 2026 + verrichtete Leistungen Herbst (einmalig)
      .then(() => ensureMwSchedule2026(sql))
      .then(
        (r) =>
          r &&
          console.log(
            `Termine Münchner Wohnen 2026: ${r.appointments} Termine, ${r.executions} Leistungen vorgemerkt`,
          ),
      )
      .catch((e) => console.error('Leistungen Münchner Wohnen:', e)),
  90_000,
).unref();

// Gemeinde Planegg: Glasreinigung halbjährlich nach Ausführung einmalig anlegen (Ahmed 30.10.)
setTimeout(
  () =>
    ensurePlaneggGlass(sql)
      .then(
        (r) =>
          r &&
          console.log(
            `Glasreinigung Planegg: ${r.created} angelegt, ${r.existing} vorhanden, fehlt: ${r.missing.join(', ') || '–'}`,
          ),
      )
      .catch((e) => console.error('Glasreinigung Planegg:', e)),
  100_000,
).unref();

// Push-Nachrichten aufs Handy (Unterweisungen, Einsätze, Anträge, Pause) – jede Minute, jede Nachricht nur einmal
let pushBusy = false;
const push = () => {
  if (pushBusy) return;
  pushBusy = true;
  runPushNotifier(sql, env)
    .catch((e) => console.error('Push:', e))
    .finally(() => (pushBusy = false));
};
setInterval(push, 60_000).unref();

// Schulen: Schulferien für künftig eingeplante Mitarbeitende eintragen (alle 6 Std., nichts doppelt)
const school = () =>
  schoolLeave(sql, { apply: true, actor: 'automatisch' })
    .then(
      (r) =>
        r.planned.length && console.log(`Schulferien automatisch: ${r.planned.length} Zeitraum/Zeiträume`),
    )
    .catch((e) => console.error('Schulferien automatisch:', e));
setTimeout(school, 120_000).unref();
setInterval(school, 6 * 60 * 60 * 1000).unref();

// Erinnerungen: tägliche Sammel-Mail (höchstens einmal je Tag, ab der eingestellten Uhrzeit)
const reminders = () =>
  sendDailyReminders({
    sql,
    env,
    archive: new LocalArchiveStore(env.ARCHIVE_DIR),
    mailer: createMailer(env),
  }).catch((e) => console.error('Erinnerungen:', e));
setInterval(reminders, 15 * 60 * 1000).unref();

// Glückwünsche an Mitarbeitende (Geburtstag, Firmenjubiläum) – je Person/Anlass/Jahr genau einmal
const greetings = () =>
  sendGreetings({ sql, env, mailer: createGreetingMailer(env) }).catch((e) =>
    console.error('Glückwünsche:', e),
  );
setInterval(greetings, 15 * 60 * 1000).unref();

// Bankabruf (Enable Banking): alle 30 Min. prüfen, je Konto höchstens etwa alle 4,5 Std. zwischen 6 und 21 Uhr
const bankFetch = () =>
  autoFetch({ sql, env, archive: new LocalArchiveStore(env.ARCHIVE_DIR), mailer: createMailer(env) }).catch(
    (e) => console.error('Bankabruf:', e),
  );
setInterval(bankFetch, 30 * 60 * 1000).unref();

// Systemwächter: alle 5 Min. Datenbank, KoSIT, Speicher, Sicherung, Mail prüfen, Störungen per Mail melden
const watchdog = () =>
  watch({ sql, env, mailer: createMailer(env) }).catch((e) => console.error('Systemwächter:', e));
setTimeout(watchdog, 90_000).unref();
setInterval(watchdog, 5 * 60 * 1000).unref();

// Revisionssichere Archiv-Kopie (S3 Object Lock): alle 10 Min. neue Belege kopieren (nur wenn eingerichtet)
const replica = () =>
  replicate({ sql, env })
    .then(
      (r) =>
        (r.copied || r.failed) &&
        console.log(`Archiv-Kopie: ${r.copied} kopiert, ${r.failed} Fehler, ${r.pending} offen`),
    )
    .catch((e) => console.error('Archiv-Kopie:', e));
setTimeout(replica, 120_000).unref();
setInterval(replica, 10 * 60 * 1000).unref();

const shutdown = async () => {
  await sql.end({ timeout: 5 });
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
