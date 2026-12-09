import { AddressBlock } from './address-block.js';
import type { FC } from 'hono/jsx';
import {
  type BillingCycle,
  CYCLE_LABEL,
  billsInMonthlyRun,
  isPeriodic,
  monthBounds,
  monthLabelDe,
  isAutoQtyUnit,
  serviceQuantity,
  todayBerlin,
} from '../domain/invoice/calc.js';
import { type Cents, type Quantity, type VatRate, lineNet } from '../domain/money/money.js';
import type { DeductionRow } from '../services/service-deductions.js';
import { workDaysLabel } from '../services/subcontract-days.js';
import { UNIT_LABELS, unitLabel } from '../domain/invoice/types.js';
import type { InvoiceGroupRow } from '../services/invoice-groups.js';
import {
  type ServiceType,
  type SiteService,
  type SiteServiceRow,
  isRegieRate,
} from '../services/masterdata.js';
import { centsToInput, milliToInput } from './forms.js';
import { Icon } from './icons.js';
import { dateDe, euro } from './layout.js';
import { TypeSelect } from './pages-invoices.js';

/*
 * Leistungen am Objekt wie die Fortytools-„Aufträge“: Liste aktiver Leistungen, Bearbeiten je Leistung
 * (Abrechnung, Ausführung) und „Regelmäßige Leistung(en) abrechnen“ mit Abrechnungsmonat und Rechnungsdatum.
 */

const target = (sv: SiteServiceRow) =>
  (sv.separate_invoice ? 'eigene Rechnung' : sv.group_name ? `Gruppe: ${sv.group_name}` : 'wie Objekt') +
  (sv.bill_address ? ` · Rechnung an ${sv.bill_address.name}` : '');

/** Menge im laufenden Monat (bei „nach Arbeitstagen“ berechnet) */
const qtyNow = (sv: SiteServiceRow): bigint => {
  if (!sv.work_days?.length) return sv.quantity_milli;
  const m = monthBounds(todayBerlin().slice(0, 7));
  return serviceQuantity(
    {
      ...sv,
      id: sv.id,
      kind: 'monthly_flat',
      unitCode: sv.unit_code,
      quantity: sv.quantity_milli as Quantity,
      unitPrice: sv.unit_price_cents as Cents,
      vatRate: sv.vat_rate_bp as VatRate,
      validFrom: sv.valid_from,
      validTo: sv.valid_to,
      workDays: sv.work_days,
      hoursPerDay: sv.hours_per_day_milli as Quantity | null,
      closures: sv.closures ?? null,
    },
    m.start,
    m.end,
  );
};
const lineTotal = (sv: SiteServiceRow) => (qtyNow(sv) * sv.unit_price_cents + 500n) / 1000n;

/** Leistungen als ruhige Zeilen (Ahmed 08.10.: „übersichtlicher“): Titel + Art, Zeitraum/Zyklus, Menge × Preis, Gesamt. */
/** Stand je Leistung (neue Oberfläche): abgerechnet, offen, vorgemerkt, fällig */
export type SvcStep = { t: string; tone: 'ok' | 'now' | 'open' | 'err' };
const ServiceGroup: FC<{
  title: string;
  rows: SiteServiceRow[];
  siteId: string;
  progress?: Map<string, SvcStep[]> | undefined;
}> = ({ title, rows, siteId, progress }) =>
  rows.length === 0 ? null : (
    <div class="svc-group">
      {title && (
        <div class="svc-head">
          {title} <span class="mut">({rows.length})</span>
        </div>
      )}
      {rows.map((sv) => {
        const lines = (sv.note ?? '').split('\n').filter((x) => x.trim());
        return (
          <div class="svc-line">
            <a class="svc-row" href={`/objekte/${siteId}/leistungen/${sv.id}`}>
              <div class="svc-main">
                <b>
                  {sv.lv_pos ? <span class="mut">{sv.lv_pos} </span> : null}
                  {sv.description}
                </b>
                <div class="small mut">
                  {[
                    sv.type_name,
                    sv.always_unfinished ? 'immer unfertig' : null,
                    sv.attach_timesheet ? 'mit Stundennachweis' : null,
                    sv.auto_invoice ? 'Rechnung nach Unterschrift' : null,
                    sv.no_bill_months?.length
                      ? `keine Rechnung im ${sv.no_bill_months
                          .map(
                            (m) =>
                              [
                                'Jan',
                                'Feb',
                                'Mär',
                                'Apr',
                                'Mai',
                                'Jun',
                                'Jul',
                                'Aug',
                                'Sep',
                                'Okt',
                                'Nov',
                                'Dez',
                              ][m - 1],
                          )
                          .join(', ')}`
                      : null,
                    sv.order_reference ? `Bestellnr. ${sv.order_reference}` : null,
                    target(sv) === 'wie Objekt' ? null : target(sv),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                {progress?.get(sv.id)?.length ? (
                  <div class="svc-steps">
                    {progress.get(sv.id)!.map((x) => (
                      <span class={`svc-step ${x.tone}`}>
                        {x.tone === 'ok' && <Icon name="check" size={12} />}
                        {x.t}
                      </span>
                    ))}
                  </div>
                ) : null}
                {lines.length > 0 && (
                  <div class="svc-note small" title={sv.note ?? ''}>
                    {lines.slice(0, 2).join(' · ')}
                    {lines.length > 2 && <span class="mut"> … (+{lines.length - 2} Zeilen)</span>}
                  </div>
                )}
              </div>
              <div class="svc-when small">
                <div>
                  {CYCLE_LABEL[sv.billing_cycle]}
                  {sv.kind !== 'monthly_flat' && isPeriodic(sv.billing_cycle) && ' · nach Ausführung'}
                </div>
                <div class="mut">
                  ab {dateDe(sv.valid_from)}
                  {sv.valid_to ? ` bis ${dateDe(sv.valid_to)}` : ''}
                </div>
                {sv.last_billed_month && <div class="mut">zuletzt {monthLabelDe(sv.last_billed_month)}</div>}
              </div>
              <div class="svc-qty small">
                {milliToInput(qtyNow(sv))} {unitLabel(sv.unit_code, qtyNow(sv))} × {euro(sv.unit_price_cents)}
                {!!sv.work_days?.length && (
                  <div class="mut">
                    {workDaysLabel(sv.work_days)}
                    {sv.unit_code === 'HUR' && sv.hours_per_day_milli
                      ? ` × ${milliToInput(sv.hours_per_day_milli)} Std.`
                      : ''}{' '}
                    · diesen Monat
                  </div>
                )}
              </div>
              <div class="svc-total">{euro(lineTotal(sv))}</div>
            </a>
            <a
              class="svc-copy"
              href={`/objekte/${siteId}/leistungen/kopieren?von=${sv.id}&ziel=${siteId}`}
              title="Leistung kopieren (auch in ein anderes Objekt des Kunden)"
            >
              <Icon name="copy" /> <span>Kopieren</span>
            </a>
            <form method="post" action={`/leistungen/${sv.id}/aktiv`} class="svc-copy svc-act">
              <input type="hidden" name="site_id" value={siteId} />
              <input type="hidden" name="active" value={sv.active ? 'false' : 'true'} />
              <button
                type="submit"
                title={
                  sv.active
                    ? 'Leistung inaktiv setzen (wird nicht mehr abgerechnet)'
                    : 'Leistung wieder aktiv setzen'
                }
                data-confirm={
                  sv.active
                    ? `„${sv.description}“ inaktiv setzen? Sie wird nicht mehr abgerechnet und steht unter „Inaktive Leistungen“.`
                    : undefined
                }
              >
                <Icon name={sv.active ? 'x' : 'undo'} /> <span>{sv.active ? 'Inaktiv' : 'Aktivieren'}</span>
              </button>
            </form>
          </div>
        );
      })}
    </div>
  );

/** Regiestundensätze des Objekts: mehrere Sätze (z. B. Reinigungskraft, Vorarbeiter, Sonn-/Feiertag), anlegen auch für alle Objekte des Kunden */
const RegieRates: FC<{
  siteId: string;
  rates: SiteServiceRow[];
  token: string;
  customerName: string;
  siteCount: number;
  today: string;
}> = ({ siteId, rates, token, customerName, siteCount, today }) => (
  <div class="card" style="margin-top:14px" id="regiesaetze">
    <h3 style="margin-top:0">Regiestundensätze ({rates.length})</h3>
    {rates.length === 0 ? (
      <p class="small mut">
        Noch kein Regiestundensatz. Regiestunden aus Arbeitsscheinen werden mit dem Satz berechnet, den die
        Stundenzeile im Arbeitsschein bekommt.
      </p>
    ) : (
      <div class="tbl">
        <table>
          <thead>
            <tr>
              <th>Bezeichnung</th>
              <th>gültig</th>
              <th class="r">je Std. netto</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((r) => (
              <tr>
                <td>
                  <a href={`/objekte/${siteId}/leistungen/${r.id}`}>{r.description}</a>
                  {r.note && <div class="small mut">{r.note}</div>}
                </td>
                <td class="small">
                  ab {dateDe(r.valid_from)}
                  {r.valid_to ? ` bis ${dateDe(r.valid_to)}` : ''}
                </td>
                <td class="r">{euro(r.unit_price_cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
    <details open={rates.length === 0}>
      <summary>+ Regiestundensatz anlegen</summary>
      <form method="post" action={`/objekte/${siteId}/leistungen/regiesaetze`}>
        <input type="hidden" name="token" value={token} />
        <div class="grid">
          <div>
            <label for="rg-desc">Bezeichnung *</label>
            <input
              id="rg-desc"
              name="description"
              required
              maxlength={200}
              value="Regiestunde"
              list="rg-names"
              placeholder="z. B. Regiestunde Reinigungskraft"
            />
            <datalist id="rg-names">
              <option value="Regiestunde" />
              <option value="Regiestunde Reinigungskraft" />
              <option value="Regiestunde Vorarbeiter/in" />
              <option value="Regiestunde Glasreinigung" />
              <option value="Regiestunde Sonn-/Feiertag" />
              <option value="Regiestunde Nacht" />
            </datalist>
          </div>
          <div>
            <label for="rg-price">Stundensatz netto € *</label>
            <input id="rg-price" name="unit_price" required inputmode="decimal" placeholder="z. B. 32,50" />
          </div>
          <div>
            <label for="rg-from">gültig ab *</label>
            <input id="rg-from" type="date" name="valid_from" required value={today} />
          </div>
          <div>
            <label for="rg-to">gültig bis</label>
            <input id="rg-to" type="date" name="valid_to" />
          </div>
          <div>
            <label for="rg-note">Hinweis (intern)</label>
            <input id="rg-note" name="note" maxlength={300} placeholder="z. B. laut Vertrag LHM 2026" />
          </div>
        </div>
        {siteCount > 1 && (
          <label class="check">
            <input type="checkbox" name="alle" value="1" /> für alle {siteCount} aktiven Objekte von{' '}
            {customerName} anlegen
          </label>
        )}
        <div class="actions">
          <button class="btn">Regiestundensatz speichern</button>
          <span class="small mut">
            Mehrere Sätze möglich. Im Arbeitsschein wird je Stundenzeile der Satz gewählt; auf der Rechnung
            steht je Satz eine Position.
          </span>
        </div>
      </form>
    </details>
  </div>
);

export const ServicesPanel: FC<{
  siteId: string;
  services: SiteServiceRow[];
  newServiceId: string;
  siteGroup: string | null;
  month: string;
  invoiceDate: string;
  preview: {
    service: { description: string };
    line: { detail?: string | null; quantity: bigint; unitPrice: bigint };
    billedInvoice: string | null;
    billedNumber: string | null;
    billedVoid?: boolean;
  }[];
  progress?: Map<string, SvcStep[]> | undefined;
  /** Regiestundensätze: Formular-ID und Zahl der aktiven Objekte des Kunden (für „alle Objekte“) */
  regie?: { token: string; customerName: string; siteCount: number; today: string } | undefined;
}> = ({ siteId, services, newServiceId, siteGroup, month, invoiceDate, preview, progress, regie }) => {
  const rates = services.filter((s) => s.active && isRegieRate(s));
  const active = services.filter((s) => s.active && !isRegieRate(s));
  const inactive = services.filter((s) => !s.active);
  const open = preview.filter((p) => !p.billedInvoice || p.billedVoid);
  const hours = active.reduce((a, s) => a + (s.hours_target_milli ?? 0n), 0n);
  const isRun = (s: SiteServiceRow) => !billsInMonthlyRun(s.kind, s.billing_cycle);
  const regular = active.filter((s) => !isRun(s));
  const perRun = active.filter(isRun);
  // Nur heute gültige Leistungen zählen – nach einer Preisanpassung nicht alte + neue Fassung
  const today = todayBerlin();
  const monthly = regular
    .filter((s) => s.billing_cycle === 'monatlich')
    .filter((s) => s.valid_from <= today && (!s.valid_to || s.valid_to >= today))
    .reduce((a, s) => a + lineTotal(s), 0n);
  return (
    <>
      <div class="actions" style="margin-top:0">
        <a class="btn sm" href={`/objekte/${siteId}/leistungen/mehrere`}>
          + Leistungen hinzufügen
        </a>
        <a class="btn sm sec" href={`/objekte/${siteId}/leistungen/${newServiceId}`}>
          Einzeln mit allen Angaben
        </a>
        {siteGroup && <span class="small mut">Rechnungsgruppe des Objekts: {siteGroup}</span>}
        {monthly > 0n && (
          <span class="svc-sum">
            regelmäßig je Monat: <b>{euro(monthly)}</b> netto
          </span>
        )}
      </div>
      {active.length === 0 && rates.length === 0 && <div class="empty">Noch keine aktiven Leistungen.</div>}
      <ServiceGroup title="Regelmäßige Leistungen" rows={regular} siteId={siteId} progress={progress} />
      <ServiceGroup
        title="Nach Ausführung (je Ausführung, einmalig, Zyklus)"
        rows={perRun}
        siteId={siteId}
        progress={progress}
      />
      {regie && <RegieRates siteId={siteId} rates={rates} {...regie} />}
      {inactive.length > 0 && (
        <details class="svc-old">
          <summary>Inaktive Leistungen ({inactive.length})</summary>
          <ServiceGroup title="" rows={inactive} siteId={siteId} />
        </details>
      )}
      {hours > 0n && (
        <p class="small mut">Stundenvorgabe laut Leistungen: {milliToInput(hours)} Std. je Monat</p>
      )}

      <div class="card" style="margin-top:14px">
        <h3>Regelmäßige Leistungen abrechnen</h3>
        <form method="get" action={`/objekte/${siteId}/leistungen`} class="grid" style="align-items:end">
          <div>
            <label for="monat">Abrechnungsmonat</label>
            <input id="monat" type="month" name="monat" value={month} onchange="this.form.submit()" />
          </div>
          <div>
            <label for="datum_vorschau">Rechnungsdatum</label>
            <input
              id="datum_vorschau"
              type="date"
              name="datum"
              value={invoiceDate}
              onchange="this.form.submit()"
            />
          </div>
        </form>
        <div class="tbl" style="margin-top:10px">
          <table>
            <thead>
              <tr>
                <th>fällig in {monthLabelDe(month)}</th>
                <th>Zeitraum</th>
                <th class="r">Betrag</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {preview.length === 0 && (
                <tr>
                  <td colspan={4} class="mut">
                    In diesem Monat ist keine regelmäßige Leistung fällig.
                  </td>
                </tr>
              )}
              {preview.map((p) => (
                <tr>
                  <td>{p.service.description}</td>
                  <td class="small">{(p.line.detail ?? '').split('\n').pop()}</td>
                  <td class="r">{euro((p.line.quantity * p.line.unitPrice + 500n) / 1000n)}</td>
                  <td>
                    {p.billedInvoice && p.billedVoid ? (
                      <span class="badge warn">
                        <a href={`/rechnungen/${p.billedInvoice}`}>{p.billedNumber}</a> storniert/korrigiert –
                        neu abrechnen
                      </span>
                    ) : p.billedInvoice ? (
                      <a href={`/rechnungen/${p.billedInvoice}`} class="badge ok">
                        abgerechnet {p.billedNumber ?? '(Entwurf)'}
                      </a>
                    ) : (
                      <span class="badge warn">offen</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form method="post" action={`/objekte/${siteId}/abrechnen`} class="actions">
          <input type="hidden" name="monat" value={month} />
          <input type="hidden" name="datum" value={invoiceDate} />
          <button class="btn" disabled={open.length === 0}>
            Leistungen abrechnen ({open.length})
          </button>
          <span class="small mut">
            Erzeugt Rechnungsentwürfe (je Rechnungsgruppe bzw. eigene Rechnung). Alle Objekte auf einmal:
            Rechnungen → Monatslauf.
          </span>
        </form>
      </div>
    </>
  );
};

const CYCLES = Object.entries(CYCLE_LABEL) as [BillingCycle, string][];

export const ServiceForm: FC<{
  siteId: string;
  id: string;
  sv: SiteService | null;
  types: (ServiceType & { price_hint?: string | null })[];
  groups: InvoiceGroupRow[];
  today: string;
  siteNo?: string;
  /** Kopie: Felder aus `sv` vorbelegt, wird als neue Leistung gespeichert */
  copy?: boolean;
  /** Objekte des Kunden für „Kopieren in …“ */
  copyTargets?: { id: string; site_no: string; name: string }[];
  /** Vorbelegung der abweichenden Rechnungsanschrift (Anschrift laut Objekt/Gruppe/Kunde) */
  defaultAddress?: NonNullable<SiteService['bill_address']> | undefined;
}> = ({ siteId, id, sv: src, types, groups, today, siteNo, copy, copyTargets, defaultAddress }) => {
  const sv = src && copy ? { ...src, version: null, cost_center: siteNo ?? src.cost_center } : src;
  const existing = !!src && !copy;
  const tgt = sv?.separate_invoice ? 'separat' : (sv?.invoice_group_id ?? 'objekt');
  const moreOpen =
    !!sv &&
    (tgt !== 'objekt' ||
      !!sv.bill_address ||
      !!sv.lv_pos ||
      !!sv.order_reference ||
      sv.always_unfinished ||
      !!sv.attach_timesheet ||
      !!sv.no_bill_months?.length ||
      !!sv.auto_invoice ||
      !!sv.execution_notes ||
      (!!sv.cost_center && sv.cost_center !== siteNo));
  return (
    <>
      {copy && src && (copyTargets ?? []).length > 1 && (
        <form
          method="get"
          action={`/objekte/${siteId}/leistungen/kopieren`}
          class="card actions"
          style="max-width:900px;margin-bottom:12px"
        >
          <input type="hidden" name="von" value={src.id} />
          <b>Kopie anlegen in Objekt</b>
          <select name="ziel" style="max-width:420px" data-nosearch onchange="this.form.submit()">
            {(copyTargets ?? []).map((t) => (
              <option value={t.id} selected={t.id === siteId}>
                {t.site_no} · {t.name}
              </option>
            ))}
          </select>
          <noscript>
            <button class="btn sec sm">Wechseln</button>
          </noscript>
        </form>
      )}
      <form
        method="post"
        action={`/objekte/${siteId}/leistungen/${id}`}
        class="card svcform"
        style="max-width:900px"
        data-autosave={`/objekte/${siteId}/leistungen/${id}`}
        data-version={String(sv?.version ?? '')}
      >
        <style
          dangerouslySetInnerHTML={{
            __html: '.svcform h3{margin:24px 0 8px;padding-top:14px;border-top:1px solid var(--line)}',
          }}
        />
        <input type="hidden" name="version" value={String(sv?.version ?? '')} />
        <h2 style="margin-top:0">
          {copy && src
            ? `Kopie von „${src.description}“`
            : sv
              ? `Leistung „${sv.description}“`
              : 'Neue Leistung'}
        </h2>
        {copy && (
          <div class="banner" style="margin-bottom:10px">
            Kopie – prüfen und mit „Leistung anlegen“ speichern. Die ursprüngliche Leistung bleibt
            unverändert.
          </div>
        )}

        <h3>Leistung</h3>
        <div class="grid">
          <div>
            <label for="valid_from">Anfang *</label>
            <input id="valid_from" type="date" name="valid_from" value={sv?.valid_from ?? today} required />
          </div>
          <div>
            <label for="valid_to">Ende</label>
            <input id="valid_to" type="date" name="valid_to" value={sv?.valid_to ?? ''} />
          </div>
        </div>

        <h3>Details</h3>
        <div class="grid">
          <div style="grid-column:span 2">
            <label for="service_type_id">Leistungsart (Titel auf der Rechnung) *</label>
            <TypeSelect
              id="service_type_id"
              name="service_type_id"
              descName="description"
              types={types}
              typeId={sv?.service_type_id}
              desc={sv?.description}
              required
              onchange={`var o=this.options[this.selectedIndex],f=this.form,d=f.querySelector('[name=description]');if(d)d.value=o&&(o.value||o.hasAttribute('data-keep'))?o.text:'';var l=document.getElementById('labor_share');if(l&&!l.value.trim()&&o&&o.dataset.labor)l.value=o.dataset.labor;${sv ? '' : "if(o&&o.dataset.unit){var u=document.getElementById('unit_code');if(u){u.value=o.dataset.unit;u.dispatchEvent(new Event('change',{bubbles:true}))}}if(o&&o.dataset.cycle){var y=document.getElementById('billing_cycle');if(y){y.value=o.dataset.cycle;y.dispatchEvent(new Event('change',{bubbles:true}))}}"}var n=document.getElementById('note');if(n&&!n.value.trim()&&o&&o.dataset.text)n.value=o.dataset.text;`}
            />
          </div>
          <div style="grid-column:1/-1">
            <label for="note">Beschreibung (Zusatztext auf der Rechnung)</label>
            <textarea
              id="note"
              name="note"
              rows={3}
              placeholder="z. B. 3.099,86 € + 5,07% Tariflohnerhöhung ab 01.01.2026 (Enter = neue Zeile)"
            >
              {sv?.note ?? ''}
            </textarea>
          </div>
        </div>

        <h3>Abrechnung</h3>
        <div class="grid">
          <div>
            <label for="billing_cycle">Abrechnungszyklus (Einheit Stunde = je Ausführung)</label>
            <select id="billing_cycle" name="billing_cycle">
              {CYCLES.map(([k, v]) => (
                <option value={k} selected={k === (sv?.billing_cycle ?? 'monatlich')}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div id="bill-mode-box">
            <label for="bill_mode">Abrechnung bei 2-monatlich … jährlich</label>
            <select id="bill_mode" name="bill_mode">
              <option value="ausfuehrung" selected={!sv || sv.kind !== 'monthly_flat'}>
                nach Ausführung (Leistungen verrichten)
              </option>
              <option value="automatisch" selected={!!sv && sv.kind === 'monthly_flat'}>
                automatisch im Monatslauf (im Voraus je Zyklus)
              </option>
            </select>
            <div class="small mut">
              Nach Ausführung: Die Leistung wird erst abgerechnet, wenn sie unter „Leistungen verrichten“ als
              erledigt eingetragen ist; der Zyklus zeigt nur an, wann sie wieder fällig ist. Monatlich wird
              immer automatisch abgerechnet.
            </div>
          </div>
          <div>
            <label for="unit_code">Einheit</label>
            <select id="unit_code" name="unit_code">
              {Object.entries(UNIT_LABELS).map(([k, v]) => (
                <option value={k} selected={k === (sv?.unit_code ?? 'LS')}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div id="qty-fixed" hidden={!!sv?.work_days?.length && isAutoQtyUnit(sv.unit_code)}>
            <label for="quantity">Menge *</label>
            <input id="quantity" name="quantity" value={sv ? milliToInput(sv.quantity_milli) : '1'} />
          </div>
          {/* Ahmed 24.10.: je Tag / je Stunde – Menge je Monat aus den Arbeitstagen ohne Feiertage */}
          <div id="svc-days" style="grid-column:1/-1" hidden={!isAutoQtyUnit(sv?.unit_code ?? 'LS')}>
            <div class="chk">
              <input
                type="checkbox"
                id="days_auto"
                checked={!!sv?.work_days?.length}
                data-reveal="#svc-days-f"
              />
              <label for="days_auto">
                Menge automatisch nach Arbeitstagen bzw. Wochen berechnen (je Abrechnungszeitraum)
              </label>
            </div>
            <div id="svc-days-f" class="ln-days" hidden={!sv?.work_days?.length}>
              <span class="small mut">Tage:</span>
              {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d, i) => (
                <label class="ln-wd">
                  <input
                    type="checkbox"
                    name="work_days"
                    value={String(i + 1)}
                    checked={sv?.work_days?.length ? sv.work_days.includes(i + 1) : i < 5}
                  />
                  {d}
                </label>
              ))}
              <label class="ln-wd" id="svc-hpd" hidden={sv?.unit_code !== 'HUR'}>
                Std. je Tag
                <input
                  name="hours_per_day"
                  inputmode="decimal"
                  style="width:70px"
                  value={sv?.hours_per_day_milli ? milliToInput(sv.hours_per_day_milli) : ''}
                  placeholder="2,5"
                />
              </label>
              <span class="small mut">
                Menge = Arbeitstage im Abrechnungszeitraum (ohne Feiertage Bayern, nur innerhalb Beginn/Ende){' '}
                × Std. je Tag – im Monatslauf je Monat neu berechnet. Einheit Woche: Kalenderwochen (Mo–So)
                mit mindestens einem dieser Tage; eine Woche zählt in dem Monat, in dem ihr Donnerstag liegt
                (z. B. November 2026 = KW 45–48 = 4 Wochen).
              </span>
            </div>
          </div>
          <script
            dangerouslySetInnerHTML={{
              __html: `(function(){var u=document.getElementById('unit_code'),box=document.getElementById('svc-days'),a=document.getElementById('days_auto'),f=document.getElementById('svc-days-f'),q=document.getElementById('qty-fixed'),h=document.getElementById('svc-hpd');if(!u||!box)return;
function sync(){var on=u.value==='DAY'||u.value==='HUR'||u.value==='WEE';box.hidden=!on;h.hidden=u.value!=='HUR';var auto=on&&a.checked;f.hidden=!auto;q.hidden=auto;f.querySelectorAll('input').forEach(function(i){i.disabled=!auto;});}
u.addEventListener('change',sync);a.addEventListener('change',sync);sync();
var cy=document.getElementById('billing_cycle'),bm=document.getElementById('bill-mode-box');if(cy&&bm){var bs=function(){bm.hidden=['monatlich','einmalig','je_ausfuehrung'].indexOf(cy.value)>=0;};cy.addEventListener('change',bs);bs();}})();`,
            }}
          />
          <div>
            <label for="unit_price">Preis (netto, €, zzgl. 19 % USt) *</label>
            <input
              id="unit_price"
              name="unit_price"
              value={sv ? centsToInput(sv.unit_price_cents) : ''}
              placeholder="3.257,05"
              required
            />
          </div>
          <div>
            <label for="labor_share">Lohnkostenanteil (%) *</label>
            <input
              id="labor_share"
              name="labor_share"
              value={sv?.labor_share_bp != null ? String(sv.labor_share_bp / 100).replace('.', ',') : ''}
              placeholder="z. B. 80"
              inputmode="decimal"
              required
            />
            <div class="small mut">
              Anteil der Lohnkosten am Preis – Grundlage für Preisanpassungen bei Tariflohnerhöhungen.
            </div>
          </div>
        </div>

        {/* Ahmed 02.12.: selten Gebrauchtes eingeklappt – offen, sobald etwas davon eingetragen ist */}
        <details class="more-fields" open={moreOpen}>
          <summary>
            <b>Weitere Angaben</b>{' '}
            <span class="small mut">
              Kostenstelle, Rechnungsgruppe, andere Rechnungsanschrift, LV-Position, Bestellnummer, Monate
              ohne Rechnung, Stundennachweis, Ausführungshinweise
            </span>
          </summary>
          <div class="grid" style="margin-top:8px">
            <div>
              <label for="cost_center">Kostenstelle</label>
              <input
                id="cost_center"
                name="cost_center"
                value={sv?.cost_center ?? siteNo ?? ''}
                placeholder={siteNo ?? ''}
              />
            </div>
            <div>
              <label for="invoice_target">Rechnungsgruppe</label>
              <select id="invoice_target" name="invoice_target">
                <option value="objekt" selected={tgt === 'objekt'}>
                  wie Objekt
                </option>
                <option value="separat" selected={tgt === 'separat'}>
                  eigene Rechnung für diese Leistung
                </option>
                {groups
                  .filter((g) => g.active || g.id === sv?.invoice_group_id)
                  .map((g) => (
                    <option value={g.id} selected={tgt === g.id}>
                      Gruppe: {g.name}
                    </option>
                  ))}
              </select>
            </div>
            <div style="grid-column:1/-1">
              <div class="chk">
                <input
                  type="checkbox"
                  id="bill_custom"
                  name="bill_custom"
                  data-reveal="#bill-fields"
                  checked={!!sv?.bill_address}
                />
                <label for="bill_custom">
                  Andere Rechnungsanschrift für diese Leistung (z. B. andere Gesellschaft oder Hausverwaltung)
                </label>
              </div>
              <div id="bill-fields" hidden={!sv?.bill_address} style="margin-top:6px">
                <AddressBlock
                  id="bill_block"
                  value={sv?.bill_address ?? defaultAddress}
                  label="Rechnungsanschrift *"
                />
                <p class="small mut" style="margin:6px 0 0">
                  Die Leistung kommt dann auf eine eigene Rechnung an diese Anschrift (Leistungen mit gleicher
                  Anschrift am selben Objekt zusammen). Format, E-Mail, Zahlungsziel und Leitweg-ID bleiben
                  wie in der Rechnungsgruppe – für einen anderen Empfänger mit eigenen Angaben besser eine
                  eigene Rechnungsgruppe anlegen.
                </p>
              </div>
            </div>
            <div>
              <label for="lv_pos">LV-Position (optional)</label>
              <input
                id="lv_pos"
                name="lv_pos"
                value={sv?.lv_pos ?? ''}
                maxlength={30}
                placeholder="z. B. 1.1.1"
              />
              <div class="small mut">
                Positionsnummer aus dem Leistungsverzeichnis des Kunden – steht auf der Rechnung vor dem Text.
              </div>
            </div>
            <div>
              <label for="order_reference">Bestellnummer des Kunden</label>
              <input
                id="order_reference"
                name="order_reference"
                value={sv?.order_reference ?? ''}
                maxlength={100}
                placeholder="z. B. 4500123456"
              />
              <div class="small mut">
                Erscheint auf der Rechnung (E-Rechnung BT-13). Mehrere Leistungen mit verschiedenen Nummern
                auf einer Rechnung: je Position im Text.
              </div>
            </div>
          </div>
          <div class="chk" style="margin-top:6px">
            <input
              type="checkbox"
              id="always_unfinished"
              name="always_unfinished"
              checked={sv?.always_unfinished ?? false}
            />
            <label for="always_unfinished">
              Immer unfertig – Rechnungen mit dieser Leistung müssen vor dem Ausstellen geprüft werden (z. B.
              Mengen nach Aufmaß)
            </label>
          </div>
          <div class="chk" style="margin-top:6px">
            <input type="hidden" name="attach_timesheet_field" value="1" />
            <input
              type="checkbox"
              id="attach_timesheet"
              name="attach_timesheet"
              checked={sv?.attach_timesheet ?? false}
            />
            <label for="attach_timesheet">
              Stundennachweis an die Rechnung anhängen (Stunden je Tag, Namen geschwärzt – z. B. für die
              Unterhaltsreinigung). Die Stunden kommen aus der Einsatzplanung; Nachunternehmer unter Objekt →
              Erfasste Zeiten → „Stundennachweis für Kunden“ ergänzen.
            </label>
          </div>

          <div style="margin-top:10px">
            <input type="hidden" name="no_bill_months_field" value="1" />
            <div class="small" style="margin-bottom:4px">
              <b>Monate ohne Rechnung</b> (z. B. Schule im August) – in diesen Monaten erstellt der Monatslauf
              keine Rechnung, das Budget rechnet ohne Umsatz
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:4px 12px">
              {['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'].map(
                (m, i) => (
                  <label class="chk" style="margin:0">
                    <input
                      type="checkbox"
                      name="no_bill_months"
                      value={String(i + 1)}
                      checked={sv?.no_bill_months?.includes(i + 1) ?? false}
                    />{' '}
                    {m}
                  </label>
                ),
              )}
            </div>
          </div>

          <div class="chk" style="margin-top:6px">
            <input type="hidden" name="auto_invoice_field" value="1" />
            <input
              type="checkbox"
              id="auto_invoice"
              name="auto_invoice"
              checked={sv?.auto_invoice ?? false}
            />
            <label for="auto_invoice">
              Rechnung automatisch vorbereiten: Sobald ein Arbeitsschein mit dieser Leistung unterschrieben
              ist, entsteht der Rechnungsentwurf von selbst (Schein hängt an). Ausgestellt wird weiter von
              Hand.
            </label>
          </div>
          <div class="grid" style="margin-top:10px">
            <div style="grid-column:1/-1">
              <label for="execution_notes">Ausführungshinweise (erscheinen auf dem Arbeitsschein)</label>
              <textarea id="execution_notes" name="execution_notes" rows={3}>
                {sv?.execution_notes ?? ''}
              </textarea>
            </div>
          </div>
        </details>

        <div class="formfoot">
          <a class="btn sec" href={`/objekte/${siteId}/leistungen`}>
            ← Zurück zur Übersicht
          </a>
          <button class="btn">{existing ? 'Leistung aktualisieren' : 'Leistung anlegen'}</button>
        </div>
      </form>
    </>
  );
};

const REC_CYCLES: [BillingCycle, string][] = [
  ['monatlich', 'monatlich'],
  ['zweimonatlich', 'alle 2 Monate'],
  ['quartalsweise', 'quartalsweise'],
  ['halbjaehrlich', 'halbjährlich'],
  ['jaehrlich', 'jährlich'],
];

/**
 * Mehrere Leistungen in einem Schritt (Ahmed 02.12.): je Zeile Leistungsart, zum Anklicken „Wiederkehrend“ oder
 * „Einmalig / nach Aufwand“ und darunter die Feinwahl, dann Einheit, Menge, Preis, Lohnanteil.
 */
export const ServiceMultiForm: FC<{
  siteId: string;
  formId: string;
  types: (ServiceType & { price_hint?: string | null })[];
  today: string;
}> = ({ siteId, formId, types, today }) => (
  <form method="post" action={`/objekte/${siteId}/leistungen/mehrere`} class="ms-form" data-noautosave>
    <input type="hidden" name="form_id" value={formId} />
    <div class="ms-top">
      <div>
        <label for="ms-from">Beginn *</label>
        <input id="ms-from" type="date" name="valid_from" value={today} required />
      </div>
      <div>
        <label for="ms-to">Ende (optional)</label>
        <input id="ms-to" type="date" name="valid_to" />
      </div>
      <p class="small mut" style="margin:0;align-self:end">
        Gilt für alle Leistungen unten. Kostenstelle = Objektnummer, Rechnungsgruppe wie Objekt – Weiteres
        später je Leistung unter „Weitere Angaben“.
      </p>
    </div>
    <div id="ms-rows" data-lines>
      <div class="ms-row">
        <div class="ms-head">
          <span class="ms-no">1</span>
          <div class="ms-type">
            <TypeSelect types={types} name="r_type" descName="r_desc" />
          </div>
          <button type="button" class="ms-del" title="Zeile entfernen" aria-label="Zeile entfernen">
            ×
          </button>
        </div>
        <input type="hidden" name="r_cycle" value="monatlich" />
        <div class="ms-block">
          <div class="ms-lbl">Abrechnung *</div>
          <div class="bgroup" role="group" aria-label="Abrechnung">
            <button type="button" data-art="once">
              <span
                dangerouslySetInnerHTML={{
                  __html:
                    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
                }}
              />{' '}
              Einmalig
            </button>
            <button type="button" data-art="rec" class="on">
              <span
                dangerouslySetInnerHTML={{
                  __html:
                    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
                }}
              />{' '}
              Wiederkehrend
            </button>
            <button type="button" data-art="each">
              <span
                dangerouslySetInnerHTML={{
                  __html:
                    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/></svg>',
                }}
              />{' '}
              Pro Einsatz
            </button>
          </div>
        </div>
        <div class="ms-block" data-sub="rec">
          <div class="ms-lbl">Rhythmus *</div>
          <div class="bgroup" role="group" aria-label="Rhythmus">
            {REC_CYCLES.map(([k, l], i) => (
              <button type="button" data-cycle={k} class={i === 0 ? 'on' : ''}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <p class="small mut ms-hint" data-hint="rec2">
          Alle 2 Monate … jährlich (z. B. Glasreinigung 2× im Jahr = halbjährlich): Rechnung, wenn ausgeführt
          („Leistungen verrichten“); der Rhythmus zeigt, wann sie wieder fällig ist.
        </p>
        <p class="small mut ms-hint" data-hint="once" hidden>
          Einmal ausgeführt und einmal abgerechnet, z. B. Bauendreinigung, Grundreinigung bei Übergabe.
        </p>
        <p class="small mut ms-hint" data-hint="each" hidden>
          Ohne festen Rhythmus, Rechnung je Ausführung – z. B. Regie, Sonderreinigung, Glasreinigung auf
          Abruf.
        </p>
        <div class="ms-fields">
          <label>
            <span>Einheit</span>
            <select name="r_unit" data-nosearch>
              {Object.entries(UNIT_LABELS).map(([k, v]) => (
                <option value={k} selected={k === 'LS'}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Menge</span>
            <input name="r_qty" value="1" inputmode="decimal" />
          </label>
          <label>
            <span>Preis netto € *</span>
            <input name="r_price" inputmode="decimal" placeholder="0,00" />
          </label>
          <label>
            <span>Lohnanteil % *</span>
            <input name="r_labor" inputmode="decimal" placeholder="z. B. 80" />
          </label>
          <label class="ms-sum">
            <span>Betrag</span>
            <b data-sum>–</b>
          </label>
        </div>
        <textarea name="r_note" rows={1} placeholder="Beschreibung auf der Rechnung (optional)" />
      </div>
    </div>
    <button type="button" class="btn sec" id="ms-add" style="margin:4px 0 12px">
      + weitere Leistung
    </button>
    <div class="formfoot">
      <button class="btn" id="ms-save">
        Leistungen anlegen
      </button>
      <span class="small mut" id="ms-total"></span>
      <a class="btn sec" href={`/objekte/${siteId}/leistungen`} style="margin-left:auto">
        Abbrechen
      </a>
    </div>
    <script dangerouslySetInnerHTML={{ __html: MS_JS }} />
  </form>
);

const MS_JS = `(function(){
var box=document.getElementById('ms-rows');if(!box)return;var tpl=box.firstElementChild.cloneNode(true);
function num(v){v=String(v||'').trim().replace(/\\s|€/g,'');if(!v)return NaN;if(v.indexOf(',')>=0)v=v.replace(/\\./g,'').replace(',','.');return parseFloat(v);}
function fmt(c){return (c/100).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';}
var PER={monatlich:'/ Monat',zweimonatlich:'alle 2 Monate',quartalsweise:'/ Quartal',halbjaehrlich:'/ Halbjahr',jaehrlich:'/ Jahr',einmalig:'einmalig',je_ausfuehrung:'je Ausführung'};
function artOf(c){return c==='einmalig'?'once':c==='je_ausfuehrung'?'each':'rec';}
function setCycle(row,c){row.querySelector('[name=r_cycle]').value=c;var a=artOf(c);if(a==='rec')row.dataset.rec=c;
row.querySelectorAll('[data-art]').forEach(function(b){b.classList.toggle('on',b.dataset.art===a);});
row.querySelectorAll('[data-sub]').forEach(function(s){s.hidden=s.dataset.sub!==a;});
row.querySelectorAll('[data-cycle]').forEach(function(b){b.classList.toggle('on',b.dataset.cycle===c);});
row.querySelectorAll('[data-hint]').forEach(function(h){var k=h.dataset.hint;h.hidden=k==='rec2'?(a!=='rec'||c==='monatlich'):k!==a;});calc();}
function calc(){var tot=0;Array.prototype.forEach.call(box.children,function(row,i){row.querySelector('.ms-no').textContent=i+1;
var q=num(row.querySelector('[name=r_qty]').value),p=num(row.querySelector('[name=r_price]').value),c=row.querySelector('[name=r_cycle]').value,s=row.querySelector('[data-sum]');
if(isFinite(q)&&isFinite(p)){var v=Math.round(q*p*100);s.textContent=fmt(v)+' '+(PER[c]||'');if(c==='monatlich')tot+=v;}else s.textContent='–';});
var n=box.children.length;document.getElementById('ms-save').textContent=n===1?'Leistung anlegen':n+' Leistungen anlegen';
document.getElementById('ms-total').textContent=tot?'zusammen monatlich '+fmt(tot)+' netto':'';
box.querySelectorAll('.ms-del').forEach(function(b){b.style.visibility=n>1?'':'hidden';});}
box.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var row=b.closest('.ms-row');
if(b.dataset.art){setCycle(row,b.dataset.art==='once'?'einmalig':b.dataset.art==='each'?'je_ausfuehrung':(row.dataset.rec||'monatlich'));}
else if(b.dataset.cycle){setCycle(row,b.dataset.cycle);}
else if(b.classList.contains('ms-del')&&box.children.length>1){row.remove();calc();}});
box.addEventListener('change',function(e){var t=e.target;if(t.name!=='r_type')return;var row=t.closest('.ms-row'),o=t.selectedOptions[0];if(!o||!o.value)return;
var d=row.querySelector('[name=r_desc]');if(d)d.value=o.text;
if(o.dataset.unit){var u=row.querySelector('[name=r_unit]');u.value=o.dataset.unit;if(u._cbLabel)u._cbLabel();}
if(o.dataset.cycle)setCycle(row,o.dataset.cycle);
var l=row.querySelector('[name=r_labor]');if(o.dataset.labor&&!l.value.trim())l.value=o.dataset.labor;
var n=row.querySelector('[name=r_note]');if(o.dataset.text&&!n.value.trim())n.value=o.dataset.text;});
box.addEventListener('input',calc);
document.getElementById('ms-add').addEventListener('click',function(){var r=tpl.cloneNode(true);box.appendChild(r);setCycle(r,'monatlich');var s=r.querySelector('select[name=r_type]');if(s)s.focus();});
setCycle(box.firstElementChild,'monatlich');
// Fehler vom Server: Zeilen wiederherstellen (eigene Sicherung, die allgemeine kennt geklonte Zeilen nicht)
var KEY='vd-ms:'+location.pathname,ss=null;try{ss=window.sessionStorage}catch(e){}
var saved=null;try{saved=ss&&JSON.parse(ss.getItem(KEY)||'null')}catch(e){}
if(saved&&document.querySelector('.flash.err')){saved.forEach(function(d,i){var r=i?box.appendChild(tpl.cloneNode(true)):box.firstElementChild;
['r_type','r_unit','r_qty','r_price','r_labor','r_note','r_desc'].forEach(function(n){var el=r.querySelector('[name='+n+']');if(el&&d[n]!=null)el.value=d[n];});setCycle(r,d.r_cycle||'monatlich');});}
else if(ss)ss.removeItem(KEY);
document.querySelector('form.ms-form').addEventListener('submit',function(e){var bad=null;Array.prototype.forEach.call(box.children,function(row){if(bad)return;var t=row.querySelector('[name=r_type]'),p=row.querySelector('[name=r_price]'),l=row.querySelector('[name=r_labor]');
if(!t.value)bad=t;else if(!isFinite(num(p.value)))bad=p;else if(!l.value.trim()&&!(t.selectedOptions[0]||{dataset:{}}).dataset.labor)bad=l;});
if(bad){e.preventDefault();bad.focus();bad.classList.add('bad');alert('Bitte in jeder Zeile Leistungsart, Preis und Lohnanteil angeben.');return;}
if(ss)try{ss.setItem(KEY,JSON.stringify(Array.prototype.map.call(box.children,function(r){var d={};r.querySelectorAll('[name]').forEach(function(el){d[el.name]=el.value});return d;})))}catch(x){}});
})();`;

/**
 * Monatsabzüge (Ahmed 09.12.): z. B. Reinigung an einem Tag ausgefallen → Minus-Position auf der Rechnung des Monats.
 */
export const DeductionPanel: FC<{
  siteId: string;
  services: SiteServiceRow[];
  deductions: DeductionRow[];
  token: string;
  month: string;
}> = ({ siteId, services, deductions, token, month }) => {
  const svcs = services.filter((s) => s.active && s.kind === 'monthly_flat');
  const open = deductions.filter((d) => !d.invoice_id);
  return (
    <div class="card" style="margin-top:14px" id="abzuege">
      <h3>
        Abzüge je Monat
        {open.length > 0 && (
          <span class="tag warn" style="margin-left:8px">
            {open.length} offen
          </span>
        )}
      </h3>
      <p class="small mut">
        Wurde eine Leistung in einem Monat nicht (vollständig) erbracht, hier den Abzug eintragen. Er kommt
        automatisch als Minus-Position auf die Rechnung dieser Leistung – Monat noch offen: im Monatslauf;
        Entwurf schon da: sofort in den Entwurf; schon ausgestellt: mit der nächsten Rechnung oder als
        Rechnungskorrektur.
      </p>
      {svcs.length === 0 ? (
        <p class="mut">Keine regelmäßigen Leistungen (Pauschalen) an diesem Objekt.</p>
      ) : (
        <details>
          <summary class="btn btn-ghost">+ Abzug eintragen</summary>
          <form method="post" action={`/objekte/${siteId}/abzuege`} data-ded style="margin-top:10px">
            <input type="hidden" name="id" value={token} />
            <div class="grid">
              <label>
                Leistung
                <select name="service" required>
                  {svcs.map((s) => {
                    const per = lineNet(qtyNow(s) as Quantity, s.unit_price_cents as Cents);
                    return (
                      <option value={s.id} data-price={String(per)}>
                        {s.description} – {euro(per)} /{' '}
                        {CYCLE_LABEL[s.billing_cycle as BillingCycle] ?? 'Monat'}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label>
                Monat
                <input type="month" name="month" value={month} required />
              </label>
              <label>
                Ausgefallene Reinigungen (optional)
                <span style="display:flex;gap:6px;align-items:center">
                  <input name="x" inputmode="numeric" style="width:70px" aria-label="ausgefallen" /> von
                  <input name="y" inputmode="numeric" style="width:70px" aria-label="Reinigungen im Monat" />
                </span>
              </label>
              <label>
                Betrag netto €
                <input name="amount" required inputmode="decimal" placeholder="z. B. 120,00" />
              </label>
              <label class="full">
                Grund (steht auf der Rechnung)
                <input
                  name="reason"
                  required
                  maxlength={300}
                  placeholder="z. B. Reinigung am 24.12. nicht ausgeführt"
                />
              </label>
              <label class="full">
                Falls der Monat schon ausgestellt ist
                <select name="mode">
                  <option value="naechste">mit der nächsten Rechnung der Leistung verrechnen</option>
                  <option value="korrektur">sofort als Rechnungskorrektur (Entwurf) erstellen</option>
                </select>
              </label>
            </div>
            <div class="actions">
              <button class="btn">Abzug speichern</button>
            </div>
          </form>
          <script
            dangerouslySetInnerHTML={{
              __html: `(function(){var f=document.querySelector('form[data-ded]');if(!f)return;
function calc(){var o=f.service.selectedOptions[0];var p=Number(o&&o.dataset.price||0);var x=parseFloat((f.x.value||'').replace(',','.'));var y=parseFloat((f.y.value||'').replace(',','.'));
if(p&&x>0&&y>0){var c=Math.round(p*x/y);f.amount.value=(c/100).toFixed(2).replace('.',',');}}
['input','change'].forEach(function(e){f.x.addEventListener(e,calc);f.y.addEventListener(e,calc);f.service.addEventListener('change',calc);});})();`,
            }}
          />
        </details>
      )}
      {deductions.length > 0 && (
        <div class="tbl" style="margin-top:10px">
          <table>
            <thead>
              <tr>
                <th>Monat</th>
                <th>Leistung</th>
                <th>Grund</th>
                <th class="r">netto</th>
                <th>Stand</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {deductions.map((d) => {
                const deletable = !d.invoice_id || d.invoice_status === 'draft';
                return (
                  <tr>
                    <td>{monthLabelDe(d.month)}</td>
                    <td>{d.service_description}</td>
                    <td>{d.reason}</td>
                    <td class="r">−{euro(d.amount_cents)}</td>
                    <td class="small">
                      {!d.invoice_id ? (
                        <span class="tag warn">offen – kommt auf die nächste Rechnung</span>
                      ) : (
                        <a href={`/rechnungen/${d.invoice_id}`}>
                          {d.correction ? 'Rechnungskorrektur ' : 'Rechnung '}
                          {d.invoice_number ?? '(Entwurf)'}
                        </a>
                      )}
                    </td>
                    <td class="r">
                      {deletable && (
                        <form
                          method="post"
                          action={`/objekte/${siteId}/abzuege/${d.id}/loeschen`}
                          style="display:inline"
                        >
                          <button
                            class="btn btn-ghost btn-sm"
                            data-confirm={
                              d.invoice_id
                                ? 'Abzug löschen? Die Position wird aus dem Entwurf entfernt.'
                                : 'Abzug löschen?'
                            }
                          >
                            Löschen
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
