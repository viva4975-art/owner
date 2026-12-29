import type { Sql } from '../db/client.js';
import { leaveBalance } from './absences.js';

/*
 * Wer bekommt den Zettel „Urlaubsplanung“ (Ahmed 29.12.): aktive Mitarbeitende, die im Planjahr an Objekten eingeplant
 * sind; wer gar keinen Einsatz im Jahr hat, zählt über die zugeordneten aktiven Objekte.
 */
export interface LeavePlanEmployee {
  id: string;
  name: string;
  personnel_no: string;
  sites: { id: string; name: string; manager_id: string | null; manager: string | null }[];
  weekend: number[];
}

export async function leavePlanEmployees(
  sql: Sql,
  p: { year: number; siteIds?: string[] | null; employeeIds?: Set<string> | null; managerId?: string | null },
): Promise<LeavePlanEmployee[]> {
  const from = `${p.year}-01-01`;
  const to = `${p.year}-12-31`;
  const rows = await sql<LeavePlanEmployee[]>`
    with plan as (
      select distinct sp.employee_id, sp.site_id from app.shift_plans sp
       where sp.employee_id is not null and sp.valid_from <= ${to}
         and (sp.valid_until is null or sp.valid_until >= ${from})
    ), link as (
      select employee_id, site_id from plan
      union
      select es.employee_id, es.site_id from app.employee_sites es
       where not exists (select 1 from plan where plan.employee_id = es.employee_id)
    )
    select e.id, e.last_name || ', ' || e.first_name as name, e.personnel_no,
           coalesce((select json_agg(json_build_object('id', s.id, 'name', s.name, 'manager_id', s.manager_user_id,
                                                       'manager', pr.display_name) order by s.name)
              from link l join app.sites s on s.id = l.site_id and s.active
              left join app.profiles pr on pr.user_id = s.manager_user_id
             where l.employee_id = e.id), '[]'::json) as sites,
           array(select distinct sp.weekday::int from app.shift_plans sp
                  where sp.employee_id = e.id and sp.weekday >= 6 and sp.valid_from <= ${to}
                    and (sp.valid_until is null or sp.valid_until >= ${from})) as weekend
      from app.employees e
     where e.status = 'aktiv' and e.entry_date <= ${to} and (e.exit_date is null or e.exit_date >= ${from})
     order by e.last_name, e.first_name, e.personnel_no`;
  const own = p.siteIds ? new Set(p.siteIds) : null;
  return rows
    .filter((e) => !p.employeeIds || p.employeeIds.has(e.id))
    .map((e) => ({
      ...e,
      // Objektleitung sieht (und druckt) nur ihre Objekte; Büro-Filter ebenso
      sites: e.sites.filter((s) => (!own || own.has(s.id)) && (!p.managerId || s.manager_id === p.managerId)),
    }))
    .filter((e) => (own || p.managerId ? e.sites.length > 0 : true));
}

export async function leavePlanPeople(sql: Sql, list: LeavePlanEmployee[], year: number, withDays: boolean) {
  const out = [];
  for (const e of list)
    out.push({
      name: e.name,
      personnelNo: e.personnel_no,
      sites: e.sites.map((s) => s.name),
      manager: [...new Set(e.sites.map((s) => s.manager).filter((m): m is string => !!m))].join(', '),
      entitlement: withDays ? (await leaveBalance(sql, e.id, year)).entitlement : null,
      weekendDays: e.weekend,
    });
  return out;
}
