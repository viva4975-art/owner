import type { FC } from 'hono/jsx';
import type { BillingGapMonth } from '../services/billing-gaps.js';
import { Icon } from './icons.js';
import { anz, euro } from './layout.js';

/**
 * Vergessene Abrechnungsmonate (Audit 25.12.): je abgelaufenem Monat die regelmäßigen Leistungen ohne Rechnung –
 * ankreuzen → Entwürfe erstellen oder bewusst nicht abrechnen (mit Grund).
 */
export const BillingGapsBox: FC<{
  months: BillingGapMonth[];
  back: string;
  waivers?: { service_id: string; month: string; note: string; site: string; description: string }[];
  open?: boolean;
}> = ({ months, back, waivers = [], open }) => {
  if (!months.length && !waivers.length) return null;
  const total = months.reduce((a, m) => a + m.net, 0n);
  return (
    <section class={`card gaps${months.length ? ' accent' : ''}`} id="vergessen">
      {months.length > 0 && (
        <>
          <h3>
            <Icon name="alert" size={16} /> Noch nicht abgerechnet: {euro(total)} netto
          </h3>
          <p class="small mut" style="margin:0 0 8px">
            Diese Monate sind vorbei, für die Leistungen gibt es aber weder Rechnung noch Entwurf.
          </p>
          {months.map((m, i) => (
            <details open={open && i === 0 && m.rows.length <= 12}>
              <summary>
                <b>{m.label}</b>
                <span>{anz(m.sites, 'Objekt', 'Objekte')}</span>
                <b class="r">{euro(m.net)}</b>
              </summary>
              <form method="post" action="/rechnungen/vergessen" data-nosave>
                <input type="hidden" name="back" value={back} />
                <div class="tbl">
                  <table data-nosort>
                    <thead>
                      <tr>
                        <th style="width:28px">
                          <input type="checkbox" aria-label="alle auswählen" data-gap-all checked />
                        </th>
                        <th>Objekt</th>
                        <th>Leistung</th>
                        <th class="r">Netto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.rows.map((r) => (
                        <tr>
                          <td>
                            <input
                              type="checkbox"
                              name="gap"
                              value={`${r.service_id}|${r.month}`}
                              aria-label={`${r.site_name} auswählen`}
                              checked
                            />
                          </td>
                          <td>
                            <a href={`/objekte/${r.site_id}/leistungen`}>
                              {r.site_no} · {r.site_name}
                            </a>
                            <div class="small mut">{r.customer_name}</div>
                          </td>
                          <td>
                            {r.description}
                            {r.voided && (
                              <div class="small" style="color:var(--warn)">
                                {r.voided} storniert/korrigiert – neu abrechnen
                              </div>
                            )}
                          </td>
                          <td class="r">{euro(r.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div class="gaps-act">
                  <button class="btn" name="aktion" value="entwurf">
                    Entwürfe erstellen
                  </button>
                  <details class="gaps-no">
                    <summary>Nicht abrechnen …</summary>
                    <input
                      name="grund"
                      maxlength={300}
                      placeholder="Warum? z. B. schon anders berechnet, nicht ausgeführt"
                      aria-label="Grund"
                    />
                    <button class="btn sec sm" name="aktion" value="verzicht">
                      Als erledigt vermerken
                    </button>
                  </details>
                </div>
              </form>
            </details>
          ))}
        </>
      )}
      {waivers.length > 0 && (
        <details class="gaps-w">
          <summary class="small mut">{waivers.length} × bewusst nicht abgerechnet</summary>
          {waivers.map((w) => (
            <form method="post" action="/rechnungen/vergessen" class="small gaps-wr">
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="gap" value={`${w.service_id}|${w.month}`} />
              <span>
                {w.month.split('-').reverse().join('/')} · {w.site} · {w.description} – {w.note}
              </span>
              <button class="btn ghost sm" name="aktion" value="zurueck">
                zurücknehmen
              </button>
            </form>
          ))}
        </details>
      )}
      <script
        dangerouslySetInnerHTML={{
          __html: `document.querySelectorAll('[data-gap-all]').forEach(function(a){a.addEventListener('change',function(){a.closest('table').querySelectorAll('input[name=gap]').forEach(function(x){x.checked=a.checked})})})`,
        }}
      />
    </section>
  );
};
