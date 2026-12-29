import type { FC } from 'hono/jsx';
import { Icon } from './icons.js';

/*
 * Cockpit-Zeile der Übersicht (neue Oberfläche, Ahmed 13.11.): Personal und Objekte mit großen Zahlen bzw.
 * Ringen. Jede Zahl führt auf die passende Liste.
 */

export interface CockpitData {
  personal?: { absent: number; sick: number; noShift: number; permits: number; missing: number } | undefined;
  objects?: { uncovered: number; tickets: number; auditDue: number } | undefined;
}

const Ring: FC<{ n: number; of?: number; color: string; label: string; sub?: string; href: string }> = ({
  n,
  of,
  color,
  label,
  sub,
  href,
}) => {
  const p = of ? Math.min(100, Math.round((n / of) * 100)) : n > 0 ? 35 : 0;
  return (
    <a class="ck-r" href={href}>
      <span class="ring" style={`--p:${p};--c:${color}`}>
        <span>{n}</span>
      </span>
      <span>
        {label}
        {sub && <small>{sub}</small>}
      </span>
    </a>
  );
};

export const CockpitRow: FC<{ d: CockpitData }> = ({ d }) => {
  return (
    <div class="ck-row">
      {d.personal && (
        <section class="ck">
          <h3>
            <Icon name="users" size={17} /> Personal
            <a class="go" href="/personal" aria-label="Zum Personal">
              <Icon name="arrowRight" size={16} />
            </a>
          </h3>
          <div class="ck-rings">
            <Ring
              n={d.personal.absent}
              color="#E8A317"
              label="abwesend heute"
              sub={`${d.personal.sick} krank`}
              href="/urlaub/kalender"
            />
            <Ring
              n={d.personal.noShift}
              color="#D23B3B"
              label="ohne Einsatz"
              href="/personal?status=aktiv&einsatz=ohne"
            />
            <Ring
              n={d.personal.permits}
              color="#D23B3B"
              label="Aufenthalt"
              sub="abgelaufen / fehlt"
              href="/eingang?art=personal"
            />
            <Ring
              n={d.personal.missing}
              color="#E8A317"
              label="Unterlagen"
              sub="fehlen"
              href="/personal/unterlagen"
            />
          </div>
        </section>
      )}
      {d.objects && (
        <section class="ck">
          <h3>
            <Icon name="building" size={17} /> Objekte
            <a class="go" href="/objekte" aria-label="Zu den Objekten">
              <Icon name="arrowRight" size={16} />
            </a>
          </h3>
          <div class="ck-tiles">
            <a class="ck-t" href="/einsatzplanung/vertretungen">
              <b style={d.objects.uncovered ? 'color:#D23B3B' : ''}>{d.objects.uncovered}</b>
              <small>Vertretung fehlt (7 Tage)</small>
            </a>
            <a class="ck-t" href="/qm/tickets">
              <b style={d.objects.tickets ? 'color:#9A6400' : ''}>{d.objects.tickets}</b>
              <small>Tickets offen</small>
            </a>
            <a class="ck-t" href="/qualitaet">
              <b>{d.objects.auditDue}</b>
              <small>Audit fällig (60 Tage)</small>
            </a>
          </div>
        </section>
      )}
    </div>
  );
};
