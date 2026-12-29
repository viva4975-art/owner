import { LEAVE_DAYS_5DAY } from '../domain/time/leave.js';
import { permitNeeded } from './hr-required-docs.js';
import { normSvNumber, normTaxId, validSvNumber, validTaxId } from '../domain/hr/ids.js';
import { z } from 'zod';
import type { Sql } from '../db/client.js';
import { assertVersion, versionField } from './crm.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { recordHoursChange } from './employee-hours.js';
import { alignShiftsToExit } from './time.js';
import { BusinessError } from './errors.js';
import { appLanguageOf } from '../domain/hr/lists.js';

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optText = z.preprocess(emptyToNull, z.string().trim().nullable().default(null));
const optDate = z.preprocess(emptyToNull, z.iso.date().nullable().default(null));

export interface Employee {
  /** Niederlassung, leer = Hauptsitz */
  branch_id?: string | null;
  /** Status wie Blink (neue Oberfläche), leer = aktiv */
  hr_stage?: string | null;
  /** Arbeitsverhältnis ruht heute (Zeitraum unter employee_rest_periods) */
  resting?: boolean;
  id: string;
  personnel_no: string;
  first_name: string;
  last_name: string;
  status: 'aktiv' | 'ausgetreten';
  employment_type: 'vollzeit' | 'teilzeit' | 'minijob' | 'werkstudent' | 'aushilfe';
  entry_date: string;
  exit_date: string | null;
  weekly_hours: string | null;
  hourly_wage_cents: bigint | null;
  phone: string | null;
  email: string | null;
  languages: string[];
  annual_leave_days: string;
  days_per_week: string;
  /** Arbeitstage/Woche automatisch aus der Einsatzplanung (sonst von Hand in den Stammdaten) */
  days_auto?: boolean;
  salutation: 'Herr' | 'Frau' | 'divers' | null;
  tags: string[];
  warning_note: string | null;
  info: string | null;
  mobile: string | null;
  email_private: string | null;
  wage_level_id: string | null;
  /** Vergütung: Tariflohn (Lohngruppe), individueller Stundenlohn oder Festgehalt */
  pay_model: 'tarif' | 'individuell' | 'festgehalt' | null;
  monthly_salary_cents: bigint | null;
  /** RTV § 10 g: Sonn-/Feiertagsarbeit regelmäßig am selben Arbeitsplatz → 75 % */
  regular_sunday_work: boolean;
  carry_over_leave: boolean;
  planning_group: string | null;
  planning_notes: string | null;
  version: number;
}

export interface EmployeePrivate {
  birth_date: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  nationality: string | null;
  tax_id: string | null;
  social_security_no: string | null;
  health_insurance: string | null;
  iban: string | null;
  residence_permit_until: string | null;
  birth_place: string | null;
  birth_country: string | null;
  marital_status: string | null;
  residence_permit_info: string | null;
  work_permit_until: string | null;
  work_permit_info: string | null;
  version: number;
}

/** Vorschläge wie in Fortytools; freie Tags sind ebenfalls möglich. */
export const TAG_SUGGESTIONS = [
  'Minijob',
  'Teilzeit',
  'Vollzeit',
  'Objektleitung',
  'Springer',
  'Führerschein',
];
export const MARITAL_STATUS = [
  'ledig',
  'verheiratet',
  'eingetragene Lebenspartnerschaft',
  'geschieden',
  'verwitwet',
  'nicht verheiratet/unbekannt',
];
const tagList = z.preprocess(
  (v) =>
    typeof v === 'string'
      ? [
          ...new Set(
            v
              .split(/[,;]+/)
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ]
      : (v ?? []),
  z.array(z.string().max(40)).max(20),
);

const EMPLOYMENT_TAGS = new Set(['vollzeit', 'teilzeit', 'minijob', 'werkstudent', 'aushilfe']);

export const EMPLOYMENT_TYPES = {
  vollzeit: 'Vollzeit',
  teilzeit: 'Teilzeit',
  minijob: 'Minijob',
  werkstudent: 'Werkstudent',
  aushilfe: 'Aushilfe',
} as const;

/** IBAN-Prüfsumme (ISO 13616, mod 97). */
export function validIban(iban: string): boolean {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  const digits = rearranged.replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

export const employeeInput = z
  .object({
    personnel_no: z.string().trim().min(1, 'Personalnummer fehlt'),
    first_name: z.string().trim().min(1, 'Vorname fehlt'),
    last_name: z.string().trim().min(1, 'Nachname fehlt'),
    employment_type: z.enum(['vollzeit', 'teilzeit', 'minijob', 'werkstudent', 'aushilfe'], {
      error: 'Bitte die Beschäftigungsart wählen (Vollzeit, Teilzeit, Minijob …)',
    }),
    entry_date: z.iso.date('Eintrittsdatum fehlt'),
    exit_date: optDate,
    weekly_hours: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : null),
      z.number().min(0).max(60).nullable(),
    ),
    /** ab wann geänderte Wochenstunden/Arbeitstage gelten (leer = heute) */
    hours_valid_from: optDate,
    days_per_week: z.preprocess(
      (v) =>
        typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : null,
      z
        .number({ error: 'Arbeitstage pro Woche: Zahl von 0,5 bis 7' })
        .min(0.5, 'Arbeitstage pro Woche: 0,5 bis 7')
        .max(7, 'Arbeitstage pro Woche: 0,5 bis 7')
        .refine((n) => Number.isInteger(n * 2), 'Arbeitstage pro Woche in halben Tagen (z. B. 3 oder 2,5)')
        .nullable(),
    ),
    hourly_wage: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() ? v.trim() : null),
      z
        .string()
        .regex(/^\d{1,3}([.,]\d{1,2})?$/, 'Stundenlohn z. B. 14,25')
        .nullable(),
    ),
    phone: optText,
    email: z.preprocess(emptyToNull, z.email('Ungültige E-Mail').nullable().default(null)),
    languages: z.preprocess(
      (v) =>
        typeof v === 'string'
          ? v
              .split(/[,;]+/)
              .map((x) => x.trim())
              .filter(Boolean)
          : (v ?? []),
      z.array(z.string()),
    ),
    /** Urlaub immer laut Rahmentarifvertrag (30 Tage bei 5-Tage-Woche), nicht mehr je Mitarbeiter eingetragen */
    annual_leave_days: z.preprocess(() => LEAVE_DAYS_5DAY, z.number()),
    /** Arbeitstage: „auto“ = aus der Einsatzplanung, „fest“ = Wert aus den Stammdaten; fehlt (Import) = unverändert */
    days_mode: z.preprocess(emptyToNull, z.enum(['auto', 'fest']).nullable().default(null)),
    salutation: z.preprocess(emptyToNull, z.enum(['Herr', 'Frau', 'divers']).nullable().default(null)),
    tags: tagList,
    warning_note: optText,
    info: optText,
    mobile: optText,
    email_private: z.preprocess(emptyToNull, z.email('Ungültige weitere E-Mail').nullable().default(null)),
    wage_level_id: z.preprocess(emptyToNull, z.guid().nullable().default(null)),
    // Festgehalt: Tariflohn als Stundensatz für Urlaub/Krank/unbezahlt (Ahmed 20.12.), leer = aus dem Gehalt
    salary_level_id: z.preprocess(emptyToNull, z.guid().nullable().default(null)),
    pay_model: z.preprocess(
      emptyToNull,
      z.enum(['tarif', 'individuell', 'festgehalt']).nullable().default(null),
    ),
    monthly_salary: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\./g, '') : null),
      z
        .string()
        .regex(/^\d{1,6}(,\d{1,2})?$/, 'Festgehalt z. B. 2.450,00')
        .nullable()
        .default(null),
    ),
    carry_over_leave: z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean()),
    regular_sunday_work: z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean()),
    planning_group: optText,
    planning_notes: optText,
    version: versionField,
    // vertraulich
    birth_place: optText,
    birth_country: optText,
    marital_status: optText,
    residence_permit_info: optText,
    birth_date: optDate,
    street: optText,
    postal_code: optText,
    city: optText,
    nationality: optText,
    tax_id: z.preprocess(
      (v) => (typeof v === 'string' ? emptyToNull(normTaxId(v)) : v),
      z
        .string()
        .regex(/^\d{11}$/, 'Steuer-ID hat 11 Ziffern')
        .refine(
          validTaxId,
          'Steuer-ID ist ungültig (Prüfziffer stimmt nicht) – bitte mit dem Schreiben vom Finanzamt vergleichen',
        )
        .nullable()
        .default(null),
    ),
    social_security_no: z.preprocess(
      (v) => (typeof v === 'string' ? emptyToNull(normSvNumber(v)) : v),
      z
        .string()
        .refine(
          validSvNumber,
          'SV-Nummer ist ungültig (Aufbau 12 123456 A 123 oder Prüfziffer) – bitte mit dem SV-Ausweis vergleichen',
        )
        .nullable()
        .default(null),
    ),
    health_insurance: optText,
    iban: z.preprocess(
      emptyToNull,
      z
        .string()
        .refine(
          validIban,
          'IBAN ist ungültig (Prüfziffer stimmt nicht) – bitte mit der Bankkarte vergleichen',
        )
        .nullable()
        .default(null),
    ),
    residence_permit_until: optDate,
    work_permit_until: optDate,
    work_permit_info: optText,
    private_version: versionField,
  })
  .refine((e) => !e.exit_date || e.exit_date >= e.entry_date, {
    message: 'Austritt liegt vor dem Eintritt',
    path: ['exit_date'],
  })
  .refine((e) => e.pay_model !== 'tarif' || e.wage_level_id, {
    message: 'Bitte den Tariflohn (Lohngruppe) wählen',
    path: ['wage_level_id'],
  })
  .refine((e) => e.pay_model !== 'individuell' || e.hourly_wage, {
    message: 'Bitte den individuellen Stundenlohn eintragen',
    path: ['hourly_wage'],
  })
  .refine((e) => e.pay_model !== 'festgehalt' || e.monthly_salary, {
    message: 'Bitte das Festgehalt (brutto/Monat) eintragen',
    path: ['monthly_salary'],
  })
  .refine((e) => e.pay_model !== 'festgehalt' || (e.weekly_hours ?? 0) > 0, {
    message: 'Bei Festgehalt bitte die Wochenstunden angeben (für Mindestlohn-Prüfung und Nachkalkulation)',
    path: ['weekly_hours'],
  });

export type EmployeeInput = z.infer<typeof employeeInput>;

export async function listEmployees(
  sql: Sql,
  opts: {
    status?: 'aktiv' | 'ausgetreten';
    /** Einplanen: aktive und in den letzten 12 Monaten Ausgeschiedene (bis zum Austrittstag planbar) */
    plannable?: boolean;
    q?: string;
    tag?: string;
    withoutShift?: boolean;
    /** Objektleitung: nur Mitarbeitende, die diesen Objekten zugeordnet oder dort (laufend/künftig) eingeplant sind */
    siteIds?: string[];
  } = {},
) {
  return sql<
    (Employee & {
      residence_permit_until: string | null;
      work_permit_until: string | null;
      site_count: number;
      has_shift: boolean;
      /** Objektleitung: nur an internen Objekten (Büro) einplanbar */
      object_lead: boolean;
      street: string | null;
      postal_code: string | null;
      city: string | null;
      birth_date: string | null;
      nationality: string | null;
      site_names: string[] | null;
    })[]
  >`
    select e.*, exists (select 1 from app.employee_rest_periods r where r.employee_id = e.id
                          and current_date between r.start_date and r.end_date) as resting,
           p.residence_permit_until, p.work_permit_until::text, p.street, p.postal_code, p.city,
           p.birth_date::text, p.nationality,
           -- nur aktuelle Objekte: aktives Objekt mit laufendem oder künftigem Einsatz (Ahmed 10.10.)
           (select count(distinct sp.site_id)::int from app.shift_plans sp join app.sites s on s.id = sp.site_id
             where sp.employee_id = e.id and s.active
               and (sp.valid_until is null or sp.valid_until >= (now() at time zone 'Europe/Berlin')::date)) as site_count,
           (select array_agg(distinct s.name order by s.name) from app.shift_plans sp join app.sites s on s.id = sp.site_id
             where sp.employee_id = e.id and s.active
               and (sp.valid_until is null or sp.valid_until >= (now() at time zone 'Europe/Berlin')::date)) as site_names,
           (${hasShift(sql)} or ${isObjectLead(sql)}) as has_shift,
           ${isObjectLead(sql)} as object_lead
      from app.employees e left join app.employee_private p on p.employee_id = e.id
     where ${opts.status ? sql`e.status = ${opts.status}` : sql`true`}
       and ${
         opts.plannable
           ? sql`(e.status = 'aktiv' or e.exit_date >= ${addDaysIso(todayBerlin(), -366)})`
           : sql`true`
       }
       and ${opts.withoutShift ? sql`not ${hasShift(sql)} and not ${isObjectLead(sql)}` : sql`true`}
       and ${opts.tag ? sql`${opts.tag} = any(e.tags)` : sql`true`}
       and ${
         opts.siteIds
           ? sql`(exists (select 1 from app.employee_sites es where es.employee_id = e.id
                                and es.site_id = any(${opts.siteIds}::uuid[]))
                  or exists (select 1 from app.shift_plans sp where sp.employee_id = e.id
                                and sp.site_id = any(${opts.siteIds}::uuid[])
                                and (sp.valid_until is null or sp.valid_until >= ${todayBerlin()})))`
           : sql`true`
       }
       and ${opts.q ? sql`(e.last_name || ' ' || e.first_name || ' ' || e.personnel_no) ilike ${'%' + opts.q + '%'}` : sql`true`}
     order by e.last_name, e.first_name`;
}

/**
 * Objektleitung (Alias e): Tag „Objektleitung“ bzw. mit einem Benutzerkonto der Rolle Objektleitung verknüpft.
 * Kein Hinweis „kein Einsatz“ (Ahmed 15.11.); einplanbar nur an internen Objekten wie „Büro“ (Ahmed 29.12.).
 */
export const isObjectLead = (
  sql: Sql,
  alias = 'e',
) => sql`(exists (select 1 from unnest(${sql(alias)}.tags) t where lower(t) like 'objektleit%')
  or exists (select 1 from app.profiles pr where pr.employee_id = ${sql(alias)}.id and pr.role = 'objektleitung'))`;

/** Mitarbeiter (Alias e) hat einen laufenden oder künftigen Einsatz (wiederkehrend oder einmalig). */
const hasShift = (sql: Sql) => sql`exists (
  select 1 from app.shift_plans sp
   where sp.employee_id = e.id and (sp.valid_until is null or sp.valid_until >= ${todayBerlin()}))`;

/**
 * Aktive Mitarbeitende ohne laufenden Einsatz (Hinweis Startseite). Objektleitung: nur Mitarbeitende ihrer Objekte.
 */
export async function countWithoutShift(
  sql: Sql,
  siteIds: string[] | null = null,
  employeeIds: string[] | null = null,
): Promise<number> {
  if (siteIds && siteIds.length === 0) return 0;
  if (employeeIds && employeeIds.length === 0) return 0;
  const [r] = await sql<{ n: number }[]>`
    select count(*)::int as n from app.employees e
     where e.status = 'aktiv' and not ${hasShift(sql)} and not ${isObjectLead(sql)}
       and ${
         siteIds
           ? sql`exists (select 1 from app.employee_sites es where es.employee_id = e.id and es.site_id in ${sql(siteIds)})`
           : sql`true`
       }
       and ${employeeIds ? sql`e.id = any(${employeeIds}::uuid[])` : sql`true`}`;
  return r!.n;
}

export async function getEmployee(sql: Sql, id: string) {
  const [e] = await sql<Employee[]>`
    select e.*, exists (select 1 from app.employee_rest_periods r where r.employee_id = e.id
                          and current_date between r.start_date and r.end_date) as resting
      from app.employees e where e.id = ${id}`;
  if (!e) return undefined;
  const [p] = await sql<EmployeePrivate[]>`select * from app.employee_private where employee_id = ${id}`;
  const sites = await sql<{ id: string; site_no: string; name: string }[]>`
    select s.id, s.site_no, s.name, s.street, s.city from app.employee_sites es join app.sites s on s.id = es.site_id
     where es.employee_id = ${id} order by s.site_no`;
  return { employee: e, priv: p, sites };
}

function centsFromWage(v: string | null): bigint | null {
  if (!v) return null;
  const [eur, ct = ''] = v
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(',', '.')
    .split('.');
  return BigInt(eur!) * 100n + BigInt(ct.padEnd(2, '0'));
}

export async function saveEmployee(sql: Sql, id: string, input: EmployeeInput, actor: string) {
  const status = input.exit_date && input.exit_date <= todayBerlin() ? 'ausgetreten' : 'aktiv';
  const base = {
    personnel_no: input.personnel_no,
    first_name: input.first_name,
    last_name: input.last_name,
    employment_type: input.employment_type,
    entry_date: input.entry_date,
    exit_date: input.exit_date,
    status,
    weekly_hours: input.weekly_hours,
    // Vergütung: nur das Feld der gewählten Art bleibt gesetzt
    hourly_wage_cents:
      input.pay_model && input.pay_model !== 'individuell' ? null : centsFromWage(input.hourly_wage),
    pay_model: input.pay_model,
    monthly_salary_cents: input.pay_model === 'festgehalt' ? centsFromWage(input.monthly_salary) : null,
    phone: input.phone,
    email: input.email,
    languages: input.languages,
    annual_leave_days: input.annual_leave_days,
    ...(input.days_mode ? { days_auto: input.days_mode === 'auto' } : {}),
    salutation: input.salutation,
    // Beschäftigungsart immer als erster Tag (wie Fortytools), andere Beschäftigungsart-Tags fallen weg
    tags: [
      EMPLOYMENT_TYPES[input.employment_type],
      ...input.tags.filter((t) => !EMPLOYMENT_TAGS.has(t.trim().toLowerCase())),
    ],
    warning_note: input.warning_note,
    info: input.info,
    mobile: input.mobile,
    email_private: input.email_private,
    wage_level_id:
      input.pay_model === 'festgehalt'
        ? input.salary_level_id
        : input.pay_model && input.pay_model !== 'tarif'
          ? null
          : input.wage_level_id,
    carry_over_leave: input.carry_over_leave,
    regular_sunday_work: false,
    app_language: appLanguageOf(input.languages),
    planning_group: input.planning_group,
    planning_notes: input.planning_notes,
  };
  const priv = {
    birth_date: input.birth_date,
    street: input.street,
    postal_code: input.postal_code,
    city: input.city,
    nationality: input.nationality,
    tax_id: input.tax_id,
    social_security_no: input.social_security_no,
    health_insurance: input.health_insurance,
    iban: input.iban ? input.iban.replace(/\s/g, '').toUpperCase() : null,
    residence_permit_until: input.residence_permit_until,
    birth_place: input.birth_place,
    birth_country: input.birth_country,
    marital_status: input.marital_status,
    residence_permit_info: input.residence_permit_info,
    work_permit_until: input.work_permit_until,
    work_permit_info: input.work_permit_info,
  };
  // EU/EWR/Schweiz: kein Aufenthaltstitel/keine Arbeitserlaubnis nötig → keine Angaben (Ahmed 12.10.)
  if (!permitNeeded(input.nationality)) {
    priv.residence_permit_until = null;
    priv.residence_permit_info = null;
    priv.work_permit_until = null;
    priv.work_permit_info = null;
  }
  let exitChanged = false;
  try {
    await sql.begin(async (tx) => {
      const [cur] = await tx<
        {
          version: number;
          weekly_hours: string | null;
          days_per_week: string;
          exit_date: string | null;
          days_auto: boolean;
        }[]
      >`select version, weekly_hours::text, days_per_week::text, exit_date::text, days_auto
          from app.employees where id = ${id} for update`;
      exitChanged = !!cur && (cur.exit_date ?? null) !== (input.exit_date ?? null);
      assertVersion(cur?.version, input.version, 'Der Mitarbeiter');
      // Wochenstunden und Arbeitstage mit Verlauf: Änderung gilt ab „gültig ab“ (Zukunft → bis dahin der alte Wert)
      const oldHours = cur?.weekly_hours != null ? Number(cur.weekly_hours) : null;
      const oldDays = cur ? Number(cur.days_per_week) : 5;
      // leer (z. B. Import) = unverändert
      const newDays =
        input.days_mode === 'fest'
          ? (input.days_per_week ??
            (() => {
              throw new BusinessError(
                'Arbeitstage pro Woche angeben oder „automatisch aus der Einsatzplanung“ wählen',
              );
            })())
          : input.days_mode === 'auto'
            ? oldDays
            : (input.days_per_week ?? oldDays);
      // Ahmed 25.11.: von „automatisch“ auf „fest“ umgestellt → gilt ohne Datum ab Eintritt (frühestens 01.01. dieses
      // Jahres), sonst rechnete der Urlaub bis heute weiter mit den Tagen aus dem Plan bzw. 5. Mit „gültig ab“ wird der
      // feste Wert immer ab diesem Tag festgehalten (auch wenn er gleich bleibt – so lässt sich das Datum korrigieren).
      const switchToFixed = !!cur && cur.days_auto && input.days_mode === 'fest';
      const daysChanged = cur
        ? oldDays !== newDays || switchToFixed || (input.days_mode === 'fest' && !!input.hours_valid_from)
        : newDays !== 5;
      const hoursChanged = cur ? oldHours !== input.weekly_hours || daysChanged : true;
      const yStart = `${todayBerlin().slice(0, 4)}-01-01`;
      const validFrom = cur
        ? (input.hours_valid_from ??
          (switchToFixed ? (input.entry_date > yStart ? input.entry_date : yStart) : todayBerlin()))
        : input.entry_date;
      const row =
        cur && hoursChanged && validFrom > todayBerlin()
          ? { ...base, weekly_hours: oldHours, days_per_week: oldDays }
          : { ...base, days_per_week: newDays };
      if (cur) {
        await tx`update app.employees set ${tx({ ...row, updated_at: new Date() } as Record<string, unknown>)} where id = ${id}`;
      } else {
        await tx`insert into app.employees ${tx({ id, ...row } as Record<string, unknown>)}`;
      }
      if (hoursChanged)
        await recordHoursChange(
          tx,
          id,
          input.weekly_hours,
          validFrom,
          actor,
          null,
          daysChanged || !cur ? newDays : null,
        );
      const [curP] = await tx<
        { version: number }[]
      >`select version from app.employee_private where employee_id = ${id} for update`;
      assertVersion(curP?.version, input.private_version, 'Die vertraulichen Daten');
      if (curP) {
        await tx`update app.employee_private set ${tx({ ...priv, updated_at: new Date() } as Record<string, unknown>)}
                 where employee_id = ${id}`;
      } else {
        await tx`insert into app.employee_private ${tx({ employee_id: id, ...priv } as Record<string, unknown>)}`;
      }
      // Protokoll ohne vertrauliche Inhalte
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, ${cur ? 'update' : 'create'}, 'employee', ${id}, ${tx.json({ personnel_no: input.personnel_no })})`;
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505')
      throw new BusinessError('Personalnummer ist bereits vergeben');
    throw err;
  }
  // Austritt geändert → Einsätze zum Austrittstag beenden bzw. vorigen Stand wiederherstellen
  if (exitChanged) await alignShiftsToExit(sql, id, actor);
}

export async function setEmployeeSites(sql: Sql, id: string, siteIds: string[]) {
  await sql.begin(async (tx) => {
    await tx`delete from app.employee_sites where employee_id = ${id}`;
    for (const s of siteIds)
      await tx`insert into app.employee_sites (employee_id, site_id) values (${id}, ${s})`;
  });
}

/**
 * Vorschlag für die nächste Personalnummer: höchste Nummer im üblichen Bereich (bis 5 Stellen) + 1.
 * Einzelne lange Nummern (z. B. versehentlich eine Objekt- oder Telefonnummer eingetragen) zählen nicht –
 * sonst sprang der Vorschlag auf über 1.000.000 (Ahmed 20.10.).
 */
export async function suggestPersonnelNo(sql: Sql): Promise<string> {
  const [r] = await sql<{ n: string | null }[]>`
    select max(personnel_no::int)::text as n from app.employees where personnel_no ~ '^[0-9]{1,5}$'`;
  let n = Math.max(Number(r?.n ?? 0) + 1, 1001);
  const taken = new Set(
    (
      await sql<{ p: string }[]>`select personnel_no as p from app.employees where personnel_no is not null`
    ).map((x) => x.p),
  );
  while (taken.has(String(n))) n++;
  return String(n);
}

/** Startseite: Geburtstage (nächste 14 Tage), Firmenjubiläen, ablaufende Aufenthaltserlaubnisse (60 Tage). */
export async function hrReminders(sql: Sql) {
  const birthdays = await sql<{ id: string; name: string; birth_date: string; age: number }[]>`
    select e.id, e.first_name || ' ' || e.last_name as name, p.birth_date,
           (extract(year from age(current_date + 14, p.birth_date)))::int as age
      from app.employees e join app.employee_private p on p.employee_id = e.id
     where e.status = 'aktiv' and p.birth_date is not null
       and (make_date(extract(year from current_date)::int, extract(month from p.birth_date)::int,
                      least(extract(day from p.birth_date)::int, 28)) - current_date) between 0 and 14
     order by extract(month from p.birth_date), extract(day from p.birth_date)`;
  const jubilees = await sql<{ id: string; name: string; entry_date: string; years: number }[]>`
    select id, first_name || ' ' || last_name as name, entry_date,
           (extract(year from current_date) - extract(year from entry_date))::int as years
      from app.employees
     where status = 'aktiv' and extract(year from current_date) > extract(year from entry_date)
       and (make_date(extract(year from current_date)::int, extract(month from entry_date)::int,
                      least(extract(day from entry_date)::int, 28)) - current_date) between 0 and 14
     order by extract(month from entry_date), extract(day from entry_date)`;
  // Aufenthaltstitel und Arbeitserlaubnis getrennt, je 60 Tage vor Ablauf
  const permitRows = await sql<
    { id: string; name: string; residence_permit_until: string; kind: string; nationality: string | null }[]
  >`
    select * from (
      select e.id, e.first_name || ' ' || e.last_name as name, p.residence_permit_until::text, 'Aufenthaltstitel' as kind,
             p.nationality
        from app.employees e join app.employee_private p on p.employee_id = e.id
       where e.status = 'aktiv' and p.residence_permit_until is not null and p.residence_permit_until <= current_date + 60
      union all
      select e.id, e.first_name || ' ' || e.last_name, p.work_permit_until::text, 'Arbeitserlaubnis', p.nationality
        from app.employees e join app.employee_private p on p.employee_id = e.id
       where e.status = 'aktiv' and p.work_permit_until is not null and p.work_permit_until <= current_date + 60) x
     order by residence_permit_until`;
  // EU/EWR/Schweiz: alte Einträge (z. B. Import) lösen keine Warnung aus
  const permits = permitRows.filter((r) => permitNeeded(r.nationality));
  return { birthdays, jubilees, permits };
}

/**
 * Export für Lexware Lohn (Stammdaten). Das genaue Importformat hängt vom Lexware-Produkt ab
 * (offener Punkt) – bis dahin eine Semikolon-CSV in Excel-tauglicher Form (UTF-8 mit BOM).
 */
export async function exportEmployeesCsv(sql: Sql): Promise<string> {
  const rows = await sql`
    select e.personnel_no, e.last_name, e.first_name, e.employment_type, e.entry_date, e.exit_date, e.weekly_hours,
           e.hourly_wage_cents, p.birth_date, p.street, p.postal_code, p.city, p.nationality, p.tax_id,
           p.social_security_no, p.health_insurance, p.iban
      from app.employees e left join app.employee_private p on p.employee_id = e.id
     order by e.personnel_no`;
  const header = [
    'Personalnummer',
    'Nachname',
    'Vorname',
    'Beschäftigung',
    'Eintritt',
    'Austritt',
    'Wochenstunden',
    'Stundenlohn',
    'Geburtsdatum',
    'Straße',
    'PLZ',
    'Ort',
    'Staatsangehörigkeit',
    'Steuer-ID',
    'SV-Nummer',
    'Krankenkasse',
    'IBAN',
  ];
  const de = (d: unknown) => (typeof d === 'string' && d ? d.split('-').reverse().join('.') : '');
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.personnel_no,
      r.last_name,
      r.first_name,
      EMPLOYMENT_TYPES[r.employment_type as keyof typeof EMPLOYMENT_TYPES],
      de(r.entry_date),
      de(r.exit_date),
      r.weekly_hours != null ? String(Number(r.weekly_hours)).replace('.', ',') : '',
      r.hourly_wage_cents != null
        ? `${(r.hourly_wage_cents as bigint) / 100n},${String((r.hourly_wage_cents as bigint) % 100n).padStart(2, '0')}`
        : '',
      de(r.birth_date),
      r.street,
      r.postal_code,
      r.city,
      r.nationality,
      r.tax_id,
      r.social_security_no,
      r.health_insurance,
      r.iban,
    ]
      .map(esc)
      .join(';'),
  );
  return '﻿' + [header.join(';'), ...lines].join('\r\n') + '\r\n';
}

/** Alle verwendeten Tags (für Filter-Chips). */
export async function allTags(sql: Sql, employeeIds: string[] | null = null) {
  return sql<{ tag: string; n: number }[]>`
    select t as tag, count(*)::int as n from app.employees, unnest(tags) t
     where status = 'aktiv'
       and ${employeeIds ? sql`id = any(${employeeIds}::uuid[])` : sql`true`}
     group by t order by t`;
}

// ---------------------------------------------------------------------------
// Lohnstufen
// ---------------------------------------------------------------------------

export interface WageLevel {
  id: string;
  name: string;
  hourly_wage_cents: bigint;
  valid_from: string | null;
  note: string | null;
  active: boolean;
  version: number;
}

export async function listWageLevels(sql: Sql, all = false) {
  return sql<(WageLevel & { employees: number })[]>`
    select w.*, (select count(*)::int from app.employees e where e.wage_level_id = w.id and e.status = 'aktiv') as employees
      from app.wage_levels w where ${all ? sql`true` : sql`w.active`} order by w.name`;
}

export async function saveWageLevel(
  sql: Sql,
  id: string,
  p: {
    name: string;
    wageCents: bigint;
    validFrom: string | null;
    note: string | null;
    active: boolean;
    expectedVersion: number | null;
  },
) {
  if (!p.name.trim()) throw new BusinessError('Bitte Bezeichnung angeben');
  if (p.wageCents <= 0n) throw new BusinessError('Stundenlohn muss größer 0 sein');
  const [cur] = await sql<{ version: number }[]>`select version from app.wage_levels where id = ${id}`;
  assertVersion(cur?.version, p.expectedVersion, 'Die Lohnstufe');
  try {
    await sql`
      insert into app.wage_levels (id, name, hourly_wage_cents, valid_from, note, active)
      values (${id}, ${p.name.trim()}, ${p.wageCents}, ${p.validFrom}, ${p.note}, ${p.active})
      on conflict (id) do update set name = excluded.name, hourly_wage_cents = excluded.hourly_wage_cents,
        valid_from = excluded.valid_from, note = excluded.note, active = excluded.active`;
  } catch (e) {
    if ((e as { code?: string }).code === '23505')
      throw new BusinessError(`„${p.name.trim()}“ gibt es schon`);
    throw e;
  }
}

/** Wirksamer Stundenlohn: individueller Lohn vor Lohnstufe. */
export async function effectiveWage(sql: Sql, employeeId: string): Promise<bigint | null> {
  const [r] = await sql<{ c: bigint | null }[]>`
    select app.effective_wage_cents(e) as c from app.employees e where e.id = ${employeeId}`;
  return r?.c ?? null;
}

// ---------------------------------------------------------------------------
// Dokumentvorlagen (Serienbrief, „Neu aus Vorlage“)
// ---------------------------------------------------------------------------

/**
 * Kategorien der Personalakte (Ahmed 26.10.: „zu viele, zusammenfassen“): Vertrag mit allen Änderungen, Personalunterlagen
 * = alles Persönliche, Lohn, dazu die drei Pflicht-Nachweise Unterweisung, Kleidung, Schlüssel. Alte Kategorien werden
 * über `employeeDocCategory` zugeordnet (Bestand per Migration 20261225000001 umgestellt).
 */
export const DOC_CATEGORIES = [
  'Arbeitsvertrag',
  'Personalunterlagen',
  'Lohnabrechnung',
  'Unterweisung',
  'Arbeitskleidung',
  'Schlüssel',
  'Entwurf (aus Vorlage)',
];

/** Anzeige-Name je Kategorie (gespeichert bleibt der kurze Schlüssel). */
export const DOC_CATEGORY_LABEL: Record<string, string> = {
  Arbeitsvertrag: 'Arbeitsvertrag & Änderungen',
  Lohnabrechnung: 'Lohn',
};
export const docCategoryLabel = (k: string) => DOC_CATEGORY_LABEL[k] ?? k;

/** Kurzbeschreibung je Kategorie (Hochladen, Kopf der Gruppe). */
export const DOC_CATEGORY_HINT: Record<string, string> = {
  Arbeitsvertrag:
    'Vertrag, Zusatzvereinbarungen, Nutzungsüberlassung, Abmahnung, Kündigung/Aufhebung, Briefe',
  Personalunterlagen:
    'Personalbogen, Ausweis, Aufenthalt, Bescheinigungen, Führerschein, Einwilligungen, Sonstiges',
  Lohnabrechnung: 'Lohnabrechnungen',
};

const TO_CONTRACT = ['Vertragsänderung', 'Nutzungsüberlassung', 'Abmahnung', 'Beendigung', 'Schriftverkehr'];

/** Alte bzw. fremde Kategorie → Kategorie der Personalakte. */
export function employeeDocCategory(cat: string | null | undefined): string {
  if (cat && DOC_CATEGORIES.includes(cat)) return cat;
  if (cat && TO_CONTRACT.includes(cat)) return 'Arbeitsvertrag';
  if (cat?.startsWith('Arbeitskleidung')) return 'Arbeitskleidung';
  return 'Personalunterlagen';
}

/**
 * Unterlagen, die die Objektleitung bei ihren Leuten sehen und hochladen darf (Ahmed 19.10.: „Personalunterlagen“).
 * Nicht: Arbeitsvertrag & Änderungen (inkl. Abmahnung, Beendigung) und Lohn – nur Büro.
 */
export const TEAM_DOC_CATEGORIES = ['Personalunterlagen', 'Unterweisung', 'Arbeitskleidung', 'Schlüssel'];

/** Checkliste der Personalakte: Arbeitsvertrag Pflicht, die übrigen empfohlen (wie Pflichtdokumente am Objekt). */
export const DOC_CHECKLIST: { name: string; required: boolean; hint: string }[] = [
  { name: 'Arbeitsvertrag', required: true, hint: 'unterschriebener Vertrag (Nachweisgesetz)' },
  {
    name: 'Unterweisung',
    required: true,
    hint: 'Arbeitsschutz/Gefahrstoffe (§ 12 ArbSchG), jährlich – auch digital in der App unterschrieben',
  },
  { name: 'Arbeitskleidung', required: true, hint: 'Ausgabeprotokoll (auch über „Übergaben“)' },
  { name: 'Schlüssel', required: true, hint: 'Schlüsselquittung (auch über „Übergaben“)' },
  {
    name: 'Personalunterlagen',
    required: true,
    hint: 'Personalbogen, Ausweis, SV-Ausweis, Steuer-ID-Nachweis',
  },
];
/** Aus Word-Vorlagen erzeugte Dokumente sind Entwürfe – zählen erst als Scan der unterschriebenen Fassung. */
export const DRAFT_CATEGORY = 'Entwurf (aus Vorlage)';

export interface DocumentTemplate {
  id: string;
  title: string;
  category: string;
  body: string;
  active: boolean;
  version: number;
  audience: 'mitarbeiter' | 'kunde';
}

export async function listTemplates(
  sql: Sql,
  all = false,
  audience: 'mitarbeiter' | 'kunde' = 'mitarbeiter',
) {
  return sql<DocumentTemplate[]>`
    select * from app.document_templates where ${all ? sql`true` : sql`active`} and audience = ${audience}
     order by title`;
}

export async function saveTemplate(
  sql: Sql,
  id: string,
  p: {
    title: string;
    category: string;
    body: string;
    active: boolean;
    expectedVersion: number | null;
    audience?: 'mitarbeiter' | 'kunde';
  },
) {
  if (!p.title.trim() || !p.body.trim()) throw new BusinessError('Bitte Titel und Text angeben');
  const [cur] = await sql<{ version: number }[]>`select version from app.document_templates where id = ${id}`;
  assertVersion(cur?.version, p.expectedVersion, 'Die Vorlage');
  await sql`
    insert into app.document_templates (id, title, category, body, active, audience)
    values (${id}, ${p.title.trim()}, ${p.category}, ${p.body}, ${p.active}, ${p.audience ?? 'mitarbeiter'})
    on conflict (id) do update set title = excluded.title, category = excluded.category, body = excluded.body,
      active = excluded.active`;
}

export const TEMPLATE_FIELDS: [string, string][] = [
  ['anrede_name', 'Herr Max Mustermann'],
  ['anrede', 'Herr / Frau'],
  ['vorname', 'Vorname'],
  ['nachname', 'Nachname'],
  ['personalnummer', 'Personalnummer'],
  ['eintritt', 'Eintrittsdatum'],
  ['beschaeftigung', 'Beschäftigungsart'],
  ['wochenstunden', 'Wochenstunden'],
  ['geburtsdatum', 'Geburtsdatum'],
  ['strasse', 'Straße'],
  ['plz', 'PLZ'],
  ['ort', 'Ort'],
  ['heute', 'heutiges Datum'],
];

/** Platzhalter füllen. Unbekannte Platzhalter bleiben sichtbar stehen (fällt beim Lesen auf). */
export function fillTemplate(body: string, e: Employee, p: Partial<EmployeePrivate> | undefined): string {
  const d = (x: string | null | undefined) => (x ? x.split('-').reverse().join('.') : '');
  const anrede = e.salutation === 'divers' ? '' : (e.salutation ?? '');
  const v: Record<string, string> = {
    anrede_name: [anrede, e.first_name, e.last_name].filter(Boolean).join(' '),
    anrede,
    vorname: e.first_name,
    nachname: e.last_name,
    personalnummer: e.personnel_no,
    eintritt: d(e.entry_date),
    beschaeftigung: EMPLOYMENT_TYPES[e.employment_type],
    wochenstunden: e.weekly_hours ? String(Number(e.weekly_hours)).replace('.', ',') : '–',
    geburtsdatum: d(p?.birth_date),
    strasse: p?.street ?? '',
    plz: p?.postal_code ?? '',
    ort: p?.city ?? '',
    heute: d(todayBerlin()),
  };
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => v[k] ?? m);
}

export async function planningGroups(sql: Sql) {
  return (
    await sql<{ g: string }[]>`select distinct planning_group as g from app.employees
                                where status = 'aktiv' and planning_group is not null order by 1`
  ).map((r) => r.g);
}

// ---------------------------------------------------------------- Austritt und Wiedereintritt

export interface EmploymentPeriod {
  entry_date: string;
  exit_date: string | null;
  exit_reason: string | null;
}

export async function employmentHistory(sql: Sql, employeeId: string): Promise<EmploymentPeriod[]> {
  const past = await sql<EmploymentPeriod[]>`
    select entry_date::text, exit_date::text, exit_reason from app.employee_employments
     where employee_id = ${employeeId} order by entry_date`;
  const [cur] = await sql<EmploymentPeriod[]>`
    select entry_date::text, exit_date::text, exit_reason from app.employees where id = ${employeeId}`;
  return cur ? [...past, cur] : past;
}

/** Austritt erfassen: Datum + Grund; ab dem Tag nach dem Austritt gilt der Mitarbeiter als ausgetreten. */
export async function exitEmployee(
  sql: Sql,
  id: string,
  p: { date: string; reason: string | null; actor?: string },
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new BusinessError('Austrittsdatum fehlt');
  const [e] = await sql<
    { entry_date: string }[]
  >`select entry_date::text from app.employees where id = ${id}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  if (p.date < e.entry_date) throw new BusinessError('Austritt liegt vor dem Eintritt');
  await sql`update app.employees set exit_date = ${p.date}, exit_reason = ${p.reason?.trim() || null},
              status = case when ${p.date}::date <= (now() at time zone 'Europe/Berlin')::date then 'ausgetreten'::app.employee_status else 'aktiv'::app.employee_status end
             where id = ${id}`;
  return alignShiftsToExit(sql, id, p.actor ?? 'system');
}

/**
 * Nicht angetreten (Ahmed 22.10.): Die Person ist zum ersten Arbeitstag nicht erschienen. Austritt = Eintrittstag,
 * Grund „Nicht angetreten“, sofort ausgetreten. Ihre Einsätze (laufend/künftig) werden wieder offen („Zu planende
 * Einsätze“), offene/genehmigte Abwesenheiten storniert. Nur ohne erfasste Arbeitszeit – sonst normaler Austritt.
 * Rücknahme über „Austritt zurücknehmen“ (Einsätze dann neu zuordnen).
 */
export async function markNotStarted(sql: Sql, id: string, actor: string) {
  return sql.begin(async (tx) => {
    const [e] = await tx<{ entry_date: string; exit_date: string | null; name: string }[]>`
      select entry_date::text, exit_date::text, first_name || ' ' || last_name as name
        from app.employees where id = ${id} for update`;
    if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
    if (e.exit_date) throw new BusinessError('Für diese Person ist schon ein Austritt erfasst');
    const [cnt] = await tx<{ n: number }[]>`
      select count(*)::int as n from app.time_entries where employee_id = ${id} and status <> 'abgelehnt'`;
    const n = cnt?.n ?? 0;
    if (n > 0)
      throw new BusinessError(
        `Es sind schon ${n} Arbeitszeiten erfasst – die Person hat also gearbeitet. Bitte „Austritt erfassen“ nutzen.`,
      );
    const shifts = await tx<{ id: string }[]>`
      update app.shift_plans set employee_id = null
       where employee_id = ${id} and (valid_until is null or valid_until >= ${e.entry_date}) returning id`;
    const abs = await tx<{ id: string }[]>`
      update app.absences set status = 'storniert', decided_by = ${actor}, decided_at = now(),
             note = coalesce(note || ' · ', '') || 'nicht angetreten'
       where employee_id = ${id} and status in ('beantragt', 'genehmigt') returning id`;
    if (abs.length) await tx`delete from app.absence_hours where absence_id in ${tx(abs.map((a) => a.id))}`;
    await tx`update app.employees set exit_date = entry_date, exit_reason = 'Nicht angetreten', status = 'ausgetreten'
              where id = ${id}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'not_started', 'employee', ${id},
                     ${tx.json({ entry_date: e.entry_date, einsaetze_offen: shifts.map((s) => s.id), abwesenheiten_storniert: abs.map((a) => a.id) })})`;
    return { shifts: shifts.length, absences: abs.length };
  });
}

/** Austritt zurücknehmen (falsch erfasst): Austrittsdatum und Grund weg, Status aktiv. Änderung steht im Protokoll. */
export async function revokeExit(sql: Sql, id: string, actor = 'system') {
  const [e] = await sql<
    { exit_date: string | null }[]
  >`select exit_date::text from app.employees where id = ${id}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  if (!e.exit_date) throw new BusinessError('Es ist kein Austritt erfasst');
  await sql`update app.employees set exit_date = null, exit_reason = null, status = 'aktiv' where id = ${id}`;
  // wegen des Austritts beendete Einsätze laufen wieder wie vorher
  await alignShiftsToExit(sql, id, actor);
}

/**
 * Wiedereintritt: Die bisherige Beschäftigungszeit (Eintritt–Austritt) wird unveränderbar festgehalten, dann gelten
 * neues Eintrittsdatum, kein Austritt, Status aktiv. Personalnummer, Unterlagen und Zeiten bleiben erhalten.
 */
export async function reenterEmployee(sql: Sql, id: string, p: { date: string; actor: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) throw new BusinessError('Datum des Wiedereintritts fehlt');
  await sql.begin(async (tx) => {
    const [e] = await tx<{ entry_date: string; exit_date: string | null; exit_reason: string | null }[]>`
      select entry_date::text, exit_date::text, exit_reason from app.employees where id = ${id} for update`;
    if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
    if (!e.exit_date) throw new BusinessError('Der Mitarbeiter ist nicht ausgetreten');
    if (p.date <= e.exit_date)
      throw new BusinessError('Wiedereintritt muss nach dem letzten Austritt liegen');
    await tx`insert into app.employee_employments (id, employee_id, entry_date, exit_date, exit_reason, recorded_by)
             values (md5(${`emp-period:${id}:${e.entry_date}`})::uuid, ${id}, ${e.entry_date}, ${e.exit_date},
                     ${e.exit_reason}, ${p.actor}) on conflict do nothing`;
    await tx`update app.employees set entry_date = ${p.date}, exit_date = null, exit_reason = null, status = 'aktiv'
              where id = ${id}`;
    // neue Beschäftigung: die zum Austritt beendeten Einsätze bleiben beendet (nicht wiederherstellen)
    await tx`delete from app.shift_exit_changes where employee_id = ${id}`;
  });
}

export interface PermitWarning {
  id: string;
  name: string;
  kind: 'Aufenthaltstitel' | 'Arbeitserlaubnis';
  /** null = Datum fehlt */
  until: string | null;
  sites: string[];
}

/**
 * Objektleitung (Ahmed 14.10.): 6 Wochen vorher sehen, bei wem Aufenthaltstitel bzw. Arbeitserlaubnis fehlt oder
 * abläuft – nur Mitarbeitende, die an ihren Objekten eingeplant sind (heute bis + `days`), nur außerhalb EU/EWR/CH.
 * Keine weiteren vertraulichen Daten.
 */
export async function permitWarningsForSites(
  sql: Sql,
  siteIds: string[],
  days = 42,
): Promise<PermitWarning[]> {
  if (siteIds.length === 0) return [];
  const rows = await sql<
    {
      id: string;
      name: string;
      nationality: string | null;
      residence: string | null;
      work: string | null;
      sites: string[];
    }[]
  >`
    select e.id, e.first_name || ' ' || e.last_name as name, p.nationality,
           p.residence_permit_until::text as residence, p.work_permit_until::text as work,
           coalesce((select array_agg(distinct s.name) from app.shift_plans sp join app.sites s on s.id = sp.site_id
                      where sp.employee_id = e.id and sp.site_id = any(${siteIds}::uuid[])
                        and (sp.valid_until is null or sp.valid_until >= current_date)), '{}') as sites
      from app.employees e left join app.employee_private p on p.employee_id = e.id
     where e.status = 'aktiv'
       and exists (select 1 from app.shift_plans sp
                    where sp.employee_id = e.id and sp.site_id = any(${siteIds}::uuid[])
                      and sp.valid_from <= current_date + ${days}::int
                      and (sp.valid_until is null or sp.valid_until >= current_date))
     order by e.last_name, e.first_name`;
  const limit = addDaysIso(todayBerlin(), days);
  const out: PermitWarning[] = [];
  for (const r of rows) {
    if (!r.nationality?.trim() || !permitNeeded(r.nationality)) continue;
    if (!r.residence || r.residence <= limit)
      out.push({ id: r.id, name: r.name, kind: 'Aufenthaltstitel', until: r.residence, sites: r.sites });
    if (r.work && r.work <= limit)
      out.push({ id: r.id, name: r.name, kind: 'Arbeitserlaubnis', until: r.work, sites: r.sites });
  }
  return out.sort((a, b) => ((a.until ?? '') < (b.until ?? '') ? -1 : 1));
}

function addDaysIso(day: string, n: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
