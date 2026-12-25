import type { Sql } from '../db/client.js';
import { isManagingDirector } from '../domain/hr/employer-cost.js';
import { type SbDisability, type SbEmployee, type SbRates, sbQuota } from '../domain/hr/sb-quota.js';
import { addDays, todayBerlin } from '../domain/invoice/calc.js';
import { BusinessError } from './errors.js';

/*
 * Schwerbehinderten-Pflichtplätze (Ahmed 24.12.): lädt alle Mitarbeitenden, die im Jahr beschäftigt waren (auch
 * Ausgeschiedene, auch frühere Beschäftigungszeiten), mit Stunden-Verlauf und Schwerbehinderung und rechnet je Monat.
 */

export interface DisabilityRow extends SbDisability {
  id: string;
  employee_id: string;
  name: string;
  personnel_no: string;
  note: string | null;
  created_by: string;
}

const AZUBI = /azubi|auszubild|ausbildung/i;

export async function sbRates(
  sql: Sql,
  year: number,
): Promise<SbRates & { exact: boolean; countGf: boolean; fromYear: number | null }> {
  const [r] = await sql<
    {
      year: number;
      r1: string;
      r2: string;
      r3: string;
      r4: string;
      z40: string;
      z60: string;
      count_gf: boolean;
    }[]
  >`select year, r1_cents::text as r1, r2_cents::text as r2, r3_cents::text as r3, r4_cents::text as r4,
           zero40_cents::text as z40, zero60_cents::text as z60, count_gf
      from app.sb_levy_rates where year <= ${year} order by year desc limit 1`;
  if (!r)
    return {
      year,
      r1: 14000,
      r2: 24500,
      r3: 36000,
      r4: 72000,
      zero40: 21000,
      zero60: 41000,
      exact: false,
      countGf: false,
      fromYear: null,
    };
  return {
    year,
    r1: Number(r.r1),
    r2: Number(r.r2),
    r3: Number(r.r3),
    r4: Number(r.r4),
    zero40: Number(r.z40),
    zero60: Number(r.z60),
    exact: r.year === year,
    fromYear: r.year,
    countGf: r.count_gf,
  };
}

export async function saveSbRates(
  sql: Sql,
  year: number,
  r: { r1: number; r2: number; r3: number; r4: number; zero40: number; zero60: number; countGf: boolean },
  actor: string,
) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BusinessError('Jahr ungültig');
  for (const v of [r.r1, r.r2, r.r3, r.r4, r.zero40, r.zero60])
    if (!Number.isInteger(v) || v < 0 || v > 1_000_000) throw new BusinessError('Betrag ungültig');
  await sql`insert into app.sb_levy_rates (year, r1_cents, r2_cents, r3_cents, r4_cents, zero40_cents, zero60_cents,
                                       count_gf, updated_by)
            values (${year}, ${r.r1}, ${r.r2}, ${r.r3}, ${r.r4}, ${r.zero40}, ${r.zero60}, ${r.countGf}, ${actor})
            on conflict (year) do update set r1_cents = excluded.r1_cents, r2_cents = excluded.r2_cents,
              r3_cents = excluded.r3_cents, r4_cents = excluded.r4_cents,
              zero40_cents = excluded.zero40_cents, zero60_cents = excluded.zero60_cents, count_gf = excluded.count_gf,
              updated_by = excluded.updated_by, updated_at = now()`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'sb_rates', 'company', null, ${sql.json({ year, ...r })})`;
}

export async function listDisability(sql: Sql): Promise<DisabilityRow[]> {
  return sql<DisabilityRow[]>`
    select d.id, d.employee_id, e.first_name || ' ' || e.last_name as name, e.personnel_no, d.kind, d.gdb,
           d.valid_from::text, d.valid_to::text, d.factor, d.under18_ok, d.note, d.created_by
      from app.employee_disability d join app.employees e on e.id = d.employee_id
     order by e.last_name, e.first_name, d.valid_from`;
}

export async function saveDisability(
  sql: Sql,
  p: {
    id: string;
    employeeId: string;
    kind: string;
    gdb: number;
    validFrom: string;
    validTo: string | null;
    factor: number;
    under18Ok: boolean;
    note: string | null;
    actor: string;
  },
) {
  if (p.kind !== 'schwer' && p.kind !== 'gleichgestellt') throw new BusinessError('Bitte die Art wählen');
  if (!Number.isInteger(p.gdb) || p.gdb < 30 || p.gdb > 100)
    throw new BusinessError('GdB muss 30 bis 100 sein');
  if (p.kind === 'schwer' && p.gdb < 50)
    throw new BusinessError(
      'Schwerbehindert erst ab GdB 50 – bei GdB 30/40 nur mit Gleichstellung (Art wählen)',
    );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.validFrom)) throw new BusinessError('Bitte „gilt ab“ angeben');
  if (p.validTo && p.validTo < p.validFrom) throw new BusinessError('„gilt bis“ liegt vor „gilt ab“');
  if (![1, 2, 3].includes(p.factor)) throw new BusinessError('Anrechnung 1-, 2- oder 3-fach');
  const [e] = await sql`select 1 from app.employees where id = ${p.employeeId}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  const [dup] = await sql`select 1 from app.employee_disability where id = ${p.id}`;
  if (dup) return;
  await sql`insert into app.employee_disability
              (id, employee_id, kind, gdb, valid_from, valid_to, factor, under18_ok, note, created_by)
            values (${p.id}, ${p.employeeId}, ${p.kind}, ${p.gdb}, ${p.validFrom}, ${p.validTo}, ${p.factor},
                    ${p.under18Ok}, ${p.note}, ${p.actor})`;
  // Gesundheitsdaten nicht ins Protokoll schreiben – nur, dass etwas eingetragen wurde
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${p.actor}, 'disability_add', 'employee', ${p.employeeId}, ${sql.json({})})`;
}

export async function deleteDisability(sql: Sql, id: string, actor: string) {
  const [r] = await sql<{ employee_id: string }[]>`
    delete from app.employee_disability where id = ${id} returning employee_id`;
  if (r)
    await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
              values (${actor}, 'disability_delete', 'employee', ${r.employee_id}, ${sql.json({})})`;
}

/** Alle im Jahr beschäftigten Mitarbeitenden (auch Ausgeschiedene) mit Stunden-Verlauf und Schwerbehinderung. */
export async function loadSbEmployees(sql: Sql, year: number): Promise<SbEmployee[]> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const emps = await sql<
    {
      id: string;
      first_name: string;
      last_name: string;
      personnel_no: string;
      employment_type: string;
      entry_date: string;
      exit_date: string | null;
      weekly_hours: string | null;
      tags: string[] | null;
      md: string | null;
    }[]
  >`select e.id, e.first_name, e.last_name, e.personnel_no, e.employment_type::text, e.entry_date::text,
           e.exit_date::text, e.weekly_hours::text, e.tags,
           (select managing_director from app.company limit 1) as md
      from app.employees e
     where (e.entry_date <= ${to} and (e.exit_date is null or e.exit_date >= ${from}))
        or exists (select 1 from app.employee_employments x where x.employee_id = e.id
                    and x.entry_date <= ${to} and x.exit_date >= ${from})
     order by e.last_name, e.first_name`;
  if (!emps.length) return [];
  const ids = emps.map((e) => e.id);
  const [prev, hist, dis] = await Promise.all([
    sql<{ employee_id: string; entry_date: string; exit_date: string }[]>`
      select employee_id, entry_date::text, exit_date::text from app.employee_employments
       where employee_id = any(${ids}::uuid[])`,
    sql<{ employee_id: string; valid_from: string; weekly_hours: string | null }[]>`
      select distinct on (employee_id, valid_from) employee_id, valid_from::text, weekly_hours::text
        from app.employee_hours where employee_id = any(${ids}::uuid[]) and weekly_hours is not null
       order by employee_id, valid_from, recorded_at desc`,
    sql<(SbDisability & { employee_id: string })[]>`
      select employee_id, kind, gdb, valid_from::text, valid_to::text, factor, under18_ok
        from app.employee_disability where employee_id = any(${ids}::uuid[])`,
  ]);
  return emps.map((e) => {
    const periods = [
      ...prev.filter((p) => p.employee_id === e.id).map((p) => ({ from: p.entry_date, to: p.exit_date })),
      { from: e.entry_date, to: e.exit_date },
    ];
    const h = hist.filter((x) => x.employee_id === e.id);
    const hours = h.length
      ? h.map((x, i) => ({
          from: i === 0 ? '1900-01-01' : x.valid_from,
          to: h[i + 1] ? addDays(h[i + 1]!.valid_from, -1) : '2999-12-31',
          hours: x.weekly_hours != null ? Number(x.weekly_hours) : null,
        }))
      : [
          {
            from: '1900-01-01',
            to: '2999-12-31',
            hours: e.weekly_hours != null ? Number(e.weekly_hours) : null,
          },
        ];
    const name = `${e.first_name} ${e.last_name}`;
    return {
      id: e.id,
      name,
      personnel_no: e.personnel_no,
      periods,
      hours,
      employment_type: e.employment_type,
      azubi: (e.tags ?? []).some((t) => AZUBI.test(t)),
      gf: isManagingDirector(e.tags, { name, managingDirector: e.md }),
      disability: dis
        .filter((d) => d.employee_id === e.id)
        .map((d) => ({
          kind: d.kind,
          gdb: d.gdb,
          valid_from: d.valid_from,
          valid_to: d.valid_to,
          factor: d.factor,
          under18_ok: d.under18_ok,
        })),
    };
  });
}

export async function sbYear(sql: Sql, year: number) {
  const [emps, rates] = await Promise.all([loadSbEmployees(sql, year), sbRates(sql, year)]);
  const today = todayBerlin();
  const result = sbQuota(year, emps, rates, { until: today, countGf: rates.countGf });
  return { emps, rates, result, partial: today.slice(0, 4) === String(year) };
}
