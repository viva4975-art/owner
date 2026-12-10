import type { Sql, Tx } from '../db/client.js';
import { billingPeriod, deductionLine, monthLabelDe, type BillingCycle } from '../domain/invoice/calc.js';
import type { Cents } from '../domain/money/money.js';
import { BusinessError } from './errors.js';
import {
  createReductionCorrection,
  deleteDraft,
  toDraftInput,
  writeLines,
  type LineRow,
} from './invoices.js';
import { uuidFrom } from './photo-stamp.js';

/*
 * Monatsabzüge an regelmäßigen Leistungen (Ahmed 09.12.2026: „im Dezember wurde einmal vergessen zu reinigen“).
 * Abzug = Leistung + Monat + Betrag netto + Grund. Er kommt als Minus-Position auf die Rechnung der Leistung:
 *  - Monat noch nicht abgerechnet → automatisch im Monatslauf,
 *  - Monat als Entwurf da → sofort in den Entwurf,
 *  - Monat schon ausgestellt → mit der nächsten Rechnung der Leistung oder als Rechnungskorrektur.
 */

export interface DeductionRow {
  id: string;
  service_id: string;
  service_description: string;
  month: string;
  amount_cents: bigint;
  reason: string;
  invoice_id: string | null;
  invoice_number: string | null;
  invoice_status: string | null;
  invoice_kind: string | null;
  correction: boolean;
  created_by: string;
  created_at: string;
}

export async function listDeductions(sql: Sql, siteId: string): Promise<DeductionRow[]> {
  return sql<DeductionRow[]>`
    select d.id, d.service_id, s.description as service_description, d.month, d.amount_cents, d.reason,
           d.invoice_id, i.number as invoice_number, i.status as invoice_status, i.kind as invoice_kind,
           d.correction, d.created_by, d.created_at::text
      from app.service_deductions d
      join app.site_services s on s.id = d.service_id
      left join app.invoices i on i.id = d.invoice_id
     where d.site_id = ${siteId}
     order by d.month desc, d.created_at desc`;
}

interface Svc {
  id: string;
  site_id: string;
  description: string;
  kind: string;
  billing_cycle: BillingCycle;
  valid_from: string;
  vat_rate_bp: number;
}

/** Rechnung, die den Monat der Leistung schon abrechnet (über app.monthly_run_services und den Zeitraum). */
async function billedInvoice(tx: Tx | Sql, sv: Svc, month: string) {
  const runs = await tx<
    {
      month: string;
      invoice_id: string;
      status: string;
      reverse_charge: boolean;
      prepaid_cents: bigint;
      voided: boolean;
    }[]
  >`
    select r.month, r.invoice_id, i.status, i.reverse_charge, i.prepaid_cents,
           (i.status = 'issued' and i.net_cents + coalesce((select sum(c.net_cents) from app.invoices c
              where c.original_invoice_id = i.id and c.status = 'issued'
                and c.kind in ('cancellation', 'correction')), 0) <= 0) as voided
      from app.monthly_run_services r join app.invoices i on i.id = r.invoice_id
     where r.service_id = ${sv.id} and r.month <= ${month}
     order by r.month desc`;
  for (const r of runs) {
    const p = billingPeriod(sv.billing_cycle, sv.valid_from, r.month);
    const end = (p?.end ?? `${r.month}-31`).slice(0, 7);
    if (month >= r.month && month <= end) return r.voided ? null : r;
  }
  return null;
}

/** Wo landet ein Abzug für diesen Monat? (für die Anzeige im Formular) */
export async function deductionTarget(sql: Sql, serviceId: string, month: string) {
  const [sv] = await sql<Svc[]>`select * from app.site_services where id = ${serviceId}`;
  if (!sv) return null;
  return billedInvoice(sql, sv, month);
}

/** 19 % von netto → brutto, kaufmännisch auf Cent. */
const gross = (net: bigint, rateBp: number) => (net * BigInt(10000 + rateBp) * 2n + 10000n) / 20000n;

export async function addDeduction(
  sql: Sql,
  p: {
    id: string;
    siteId: string;
    serviceId: string;
    month: string;
    amountCents: bigint;
    reason: string;
    /** Monat schon ausgestellt: auf die nächste Rechnung (Standard) oder sofort als Rechnungskorrektur */
    mode?: 'naechste' | 'korrektur' | undefined;
  },
  actor: string,
): Promise<{ state: 'offen' | 'entwurf' | 'naechste' | 'korrektur'; invoiceId: string | null }> {
  const [done] = await sql<{ invoice_id: string | null; correction: boolean }[]>`
    select invoice_id, correction from app.service_deductions where id = ${p.id}`;
  if (done)
    return {
      state: done.correction ? 'korrektur' : done.invoice_id ? 'entwurf' : 'offen',
      invoiceId: done.invoice_id,
    };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)) throw new BusinessError('Bitte den Monat angeben');
  if (p.amountCents <= 0n) throw new BusinessError('Bitte den Betrag des Abzugs (netto) angeben');
  const reason = p.reason.trim();
  if (!reason) throw new BusinessError('Bitte den Grund angeben (steht auf der Rechnung)');
  if (reason.length > 300) throw new BusinessError('Grund zu lang (höchstens 300 Zeichen)');
  const [sv] = await sql<
    Svc[]
  >`select * from app.site_services where id = ${p.serviceId} and site_id = ${p.siteId}`;
  if (!sv) throw new BusinessError('Leistung nicht gefunden');
  if (sv.kind !== 'monthly_flat')
    throw new BusinessError('Abzüge gibt es nur für regelmäßige Leistungen (Pauschale im Monatslauf)');

  const billed = await billedInvoice(sql, sv, p.month);
  if (billed?.status === 'issued' && p.mode === 'korrektur') {
    const corrId = uuidFrom(`abzug-korrektur:${p.id}`);
    const rate = billed.reverse_charge ? 0 : sv.vat_rate_bp;
    await createReductionCorrection(
      sql,
      billed.invoice_id,
      {
        grossCents: gross(p.amountCents, rate),
        reason: `${reason} (${sv.description}, ${monthLabelDe(p.month)})`,
        id: corrId,
      },
      actor,
    );
    await sql`insert into app.service_deductions (id, service_id, site_id, month, amount_cents, reason, invoice_id,
                                                   correction, created_by)
              values (${p.id}, ${sv.id}, ${p.siteId}, ${p.month}, ${p.amountCents}, ${reason}, ${corrId}, true, ${actor})
              on conflict (id) do nothing`;
    await log(sql, actor, 'create', p.id, { ...p, amountCents: String(p.amountCents), korrektur: corrId });
    return { state: 'korrektur', invoiceId: corrId };
  }
  return sql.begin(async (tx) => {
    const draft = billed?.status === 'draft' ? billed : null;
    await tx`insert into app.service_deductions (id, service_id, site_id, month, amount_cents, reason, invoice_id,
                                                  created_by)
             values (${p.id}, ${sv.id}, ${p.siteId}, ${p.month}, ${p.amountCents}, ${reason},
                     ${draft?.invoice_id ?? null}, ${actor})`;
    if (draft) {
      const [inv] = await tx`select id from app.invoices where id = ${draft.invoice_id} for update`;
      if (!inv) throw new BusinessError('Entwurf nicht gefunden');
      const old = await tx<
        LineRow[]
      >`select * from app.invoice_lines where invoice_id = ${draft.invoice_id} order by position`;
      // Abzug direkt hinter der letzten Position derselben Leistung
      const lines = old.map(toDraftInput);
      let at = lines.length;
      lines.forEach((l, n) => {
        if (l.sourceServiceId === sv.id) at = n + 1;
      });
      lines.splice(at, 0, deductionLine({ month: p.month, amount_cents: p.amountCents, reason }, sv));
      await writeLines(tx, draft.invoice_id, lines, draft.prepaid_cents as Cents, draft.reverse_charge);
    }
    await log(tx, actor, 'create', p.id, {
      service_id: sv.id,
      month: p.month,
      amount_cents: String(p.amountCents),
      reason,
      invoice_id: draft?.invoice_id ?? null,
    });
    return {
      state: draft ? ('entwurf' as const) : billed ? ('naechste' as const) : ('offen' as const),
      invoiceId: draft?.invoice_id ?? billed?.invoice_id ?? null,
    };
  });
}

/** Löschen: offen jederzeit; im Entwurf → Position wird mit entfernt; Korrektur-Entwurf → wird gelöscht. */
export async function deleteDeduction(sql: Sql, id: string, siteId: string, actor: string) {
  const [d] = await sql<
    {
      id: string;
      service_id: string;
      month: string;
      amount_cents: bigint;
      reason: string;
      invoice_id: string | null;
      correction: boolean;
      status: string | null;
      prepaid_cents: bigint | null;
      reverse_charge: boolean | null;
    }[]
  >`
    select d.*, i.status, i.prepaid_cents, i.reverse_charge from app.service_deductions d
      left join app.invoices i on i.id = d.invoice_id
     where d.id = ${id} and d.site_id = ${siteId}`;
  if (!d) return;
  if (d.invoice_id && d.status !== 'draft')
    throw new BusinessError(
      'Der Abzug steht schon auf einer ausgestellten Rechnung – Änderung nur über eine Rechnungskorrektur',
    );
  if (d.correction && d.invoice_id) await deleteDraft(sql, d.invoice_id, actor);
  await sql.begin(async (tx) => {
    if (d.invoice_id && !d.correction) {
      const [inv] =
        await tx`select id from app.invoices where id = ${d.invoice_id} and status = 'draft' for update`;
      if (inv) {
        const old = await tx<
          LineRow[]
        >`select * from app.invoice_lines where invoice_id = ${d.invoice_id} order by position`;
        const text = `Abzug: ${d.reason}`;
        const idx = old.findIndex(
          (l) =>
            l.source_service_id === d.service_id &&
            l.description === text &&
            BigInt(l.unit_price_cents) === BigInt(d.amount_cents) &&
            BigInt(l.quantity_milli) < 0n,
        );
        if (idx >= 0) {
          old.splice(idx, 1);
          await writeLines(
            tx,
            d.invoice_id,
            old.map(toDraftInput),
            d.prepaid_cents as Cents,
            !!d.reverse_charge,
          );
        }
      }
    }
    await tx`delete from app.service_deductions where id = ${id}`;
    await log(tx, actor, 'delete', id, {
      service_id: d.service_id,
      month: d.month,
      amount_cents: String(d.amount_cents),
      reason: d.reason,
      invoice_id: d.invoice_id,
    });
  });
}

async function log(
  tx: Tx | Sql,
  actor: string,
  action: string,
  id: string,
  details: Record<string, unknown>,
) {
  await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
           values (${actor}, ${action}, 'service_deduction', ${id}, ${tx.json(details as never)})`;
}
