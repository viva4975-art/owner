import { AddressBlock } from './address-block.js';
import { applyBranch, canSwitchBranch, listBranches } from '../services/branches.js';
import { BranchField } from './branch-field.js';
import {
  AttendanceForm,
  attendancePdfForCustomer,
  attendancePdfForSites,
  attendanceQuery,
} from './attendance-form.js';
import { SchoolCard } from './routes-school-leave.js';
import { mergeSites } from '../services/site-merge.js';
import { CustomerOrders } from './routes-orders.js';
import { listOrders } from '../services/orders.js';
import { STARTUP_STEPS, createStartupPlan } from '../services/site-startup.js';
import { randomUUID } from 'node:crypto';
import { listWordTemplates } from '../services/word-templates.js';
import { WordTemplateBox } from './routes-word-templates.js';
import type { Context } from 'hono';
import type { Child } from 'hono/jsx';
import { applyTermsChoice } from '../domain/invoice/payment-terms.js';
import { PaymentTermsField } from './payment-terms-field.js';
import {
  contactInput,
  deleteContact,
  listContacts,
  listTasks,
  saveContact,
  taskVisibleTo,
} from '../services/crm.js';
import { BusinessError } from '../services/errors.js';
import { assigneeOptions } from '../services/crm.js';
import { UNIT_LABELS } from '../domain/invoice/types.js';
import { CYCLE_LABEL, formatDateDe, monthBounds, monthLabelDe, todayBerlin } from '../domain/invoice/calc.js';
import { billingPreview, parseBillAddress, releaseVoidedRuns, runMonthly } from '../services/invoices.js';
import {
  groupBillingInput,
  listInvoiceGroups,
  saveInvoiceGroup,
  setSiteInvoiceGroup,
} from '../services/invoice-groups.js';
import {
  type Customer,
  customerInput,
  getCustomer,
  getSite,
  listCustomers,
  getService,
  listServiceTypes,
  listServices,
  saveServiceType,
  listSites,
  saveCustomer,
  saveService,
  saveSite,
  serviceInput,
  setServiceActive,
  siteInput,
  type Site,
  type SiteBilling,
  suggestCustomerNo,
  suggestSiteNo,
  effectiveBilling,
  buildBuyerSnapshot,
  addRegieRates,
} from '../services/masterdata.js';
import { listDunnings } from '../services/dunning.js';
import { listOffers } from '../services/offers.js';
import { listLegacyOpenItems, listOpenItems, openItemLedger } from '../services/payments.js';
import {
  customerRevenue,
  customerRevenueYears,
  deleteCustomerBankAccount,
  entityInvoices,
  invoiceMonths,
  listCustomerBankAccounts,
  type RevenueMode,
  saveCustomerBankAccount,
} from '../services/customer-overview.js';
import {
  BankPanel,
  CustomerLedger,
  EntityInvoices,
  CustomerSide,
  MapPanel,
  OpenOffers,
  RevenuePanel,
} from './pages-customer.js';
import { linkCustomerFilesToSites, listFiles } from '../services/uploads.js';
import { SITE_DOC_CATEGORIES } from './routes-site-extra.js';
import {
  CUSTOMER_STATUS,
  CUSTOMER_TEMPLATE_FIELDS,
  type CustomerFilter,
  type CustomerStatus,
  customerSerialLetter,
  customersCsv,
  filteredCustomers,
  PAGE_SIZE,
  sitesOf,
} from '../services/customer-list.js';
import { listTemplates, saveTemplate } from '../services/employees.js';
import { uploadConfig, zipHref } from './routes-files.js';
import { filteredSites, managers, parseSiteFilter, sitesCsv, SITE_PAGE_SIZE } from '../services/site-list.js';
import { type AppEnv, type Ctx, UUID, assertSite, taskViewerOf } from './app.js';
import { HTTPException } from 'hono/http-exception';
import { DocFoldAll, FileArea, docOpen } from './files.js';
import { parseEuro, parseQuantity } from '../domain/money/money.js';
import { arr, str } from './forms.js';
import { FORMAT_LABEL, PageHead, dateDe, euro, anz } from './layout.js';
import { OfferTable } from './pages-offers.js';
import { ContactsPanel, TaskBox, TaskForm } from './pages-crm.js';
import { registerNoteRoutes } from './routes-notes.js';
import { DOSSIER_PARTS, buildCustomerDossierPdf } from '../services/customer-dossier.js';
import {
  type StaffListInput,
  loadStaff,
  staffAtSites,
  staffListDefaults,
  staffListDocx,
  staffListPdf,
} from '../services/staff-list.js';
import { saveRiskCheckForCustomer } from '../services/site-folder.js';
import { Icon } from './icons.js';
import { OpenItemsTable } from './pages-hr-finance.js';
import {
  DeductionPanel,
  ServiceForm,
  ServiceMultiForm,
  ServicesPanel,
  type SvcStep,
} from './pages-services.js';
import { uuidFrom } from '../services/photo-stamp.js';
import { ExecutePanel } from './pages-drafts.js';
import { addDeduction, deleteDeduction, listDeductions } from '../services/service-deductions.js';
import {
  deleteExecution,
  executableServices,
  executeServices,
  listOpenExecutions,
} from '../services/executions.js';
import {
  type CustomerCounts,
  CustomerForm,
  CustomerList,
  SiteList,
  GroupSummary,
  CustomerShell,
  SiteForm,
  SiteOverview,
  SiteShell,
  SiteTable,
} from './pages-masterdata.js';

const versionOf = (v: unknown) => (typeof v === 'string' && v !== '' ? Number(v) : null);

/** Netto-Umsatz je Monat der letzten 16 Monate (ausgestellte Belege inkl. Storno). */
export function registerMasterdataRoutes(ctx: Ctx) {
  const branchesFor = async (c: Context<AppEnv>) =>
    canSwitchBranch(c.get('user').role) ? listBranches(ctx.deps.sql) : [];
  const { app, deps, page, back, shells } = ctx;
  const { sql } = deps;

  // ------------------------------------------------------------------ Kunden

  const customerFilter = (get: (k: string) => string | undefined): CustomerFilter => {
    const st = get('status');
    const l = get('buchstabe')?.toUpperCase();
    return {
      // ohne Auswahl: aktive Kunden (Ahmed 07.10.); „Alle“ = status=alle
      status: st === undefined || st === '' ? 'kunde' : st in CUSTOMER_STATUS ? (st as CustomerStatus) : null,
      letter: l && /^[A-Z#]$/.test(l) ? l : null,
      q: get('q')?.trim() || null,
    };
  };

  app.get('/kunden', async (c) => {
    const filter = { ...customerFilter((k) => c.req.query(k)), branch: c.get('branch') ?? null };
    const { rows, counts, total } = await filteredCustomers(sql, filter);
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const pageNo = Math.min(pages, Math.max(1, Number(c.req.query('seite') ?? 1) || 1));
    const shown = rows.slice((pageNo - 1) * PAGE_SIZE, pageNo * PAGE_SIZE);
    const [sites, templates] = await Promise.all([
      sitesOf(
        sql,
        shown.map((x) => x.id),
      ),
      listTemplates(sql, false, 'kunde'),
    ]);
    return page(
      c,
      'Kunden',
      'kunden',
      <CustomerList
        rows={shown}
        filtered={rows.length}
        counts={counts}
        total={total}
        filter={filter}
        page={pageNo}
        sites={sites}
        templates={templates}
      />,
    );
  });

  app.get('/kunden/export.csv', async (c) => {
    const { rows } = await filteredCustomers(sql, {
      ...customerFilter((k) => c.req.query(k)),
      branch: c.get('branch') ?? null,
    });
    return new Response(customersCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="Kunden_${todayBerlin()}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.post('/kunden/serienbrief', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const filter = customerFilter((k) => str(b, k) ?? undefined);
    const { rows } = await filteredCustomers(sql, { ...filter, branch: c.get('branch') ?? null });
    try {
      const pdf = await customerSerialLetter(deps, uploadConfig(ctx), {
        runId: str(b, 'run') ?? randomUUID(),
        templateId: str(b, 'vorlage') ?? '',
        customerIds: rows.map((r) => r.id),
        actor: c.get('actor'),
      });
      return new Response(pdf, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="Serienbrief_${todayBerlin()}.pdf"`,
          'Cache-Control': 'private, no-store',
        },
      });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, '/kunden', { fehler: e.message });
      throw e;
    }
  });

  app.get('/kunden/vorlagen', async (c) => {
    const list = await listTemplates(sql, true, 'kunde');
    const t = list.find((x) => x.id === c.req.query('bearbeiten')) ?? null;
    const formId = t?.id ?? randomUUID();
    return page(
      c,
      'Briefvorlagen Kunden',
      'kunden',
      <>
        <PageHead title="Briefvorlagen für Kunden" crumbs={[['Kunden', '/kunden']]} />
        <div class="cols">
          <form
            method="post"
            action={`/kunden/vorlagen/${formId}`}
            class="card"
            data-version={String(t?.version ?? '')}
          >
            <h3>{t ? `„${t.title}“ bearbeiten` : 'Neue Vorlage'}</h3>
            <input type="hidden" name="version" value={String(t?.version ?? '')} />
            <label for="title">Betreff</label>
            <input id="title" name="title" value={t?.title ?? ''} required />
            <label for="body" style="margin-top:12px">
              Text (Anrede, Gruß und Briefkopf werden automatisch gesetzt; Leerzeile = neuer Absatz)
            </label>
            <textarea id="body" name="body" rows={12} required>
              {t?.body ?? ''}
            </textarea>
            <p class="small mut">
              Platzhalter:{' '}
              {CUSTOMER_TEMPLATE_FIELDS.map(([k, v]) => (
                <span title={v} style="margin-right:6px">
                  <code>{`{{${k}}}`}</code>
                </span>
              ))}
            </p>
            <div class="chk">
              <input type="checkbox" id="active" name="active" checked={t ? t.active : true} />
              <label for="active">aktiv</label>
            </div>
            <div class="formfoot">
              {t && (
                <a class="btn sec" href="/kunden/vorlagen">
                  Neue Vorlage
                </a>
              )}
              <button class="btn">Speichern</button>
            </div>
          </form>
          <div class="card">
            <h3>Vorlagen</h3>
            <div class="list">
              {list.map((x) => (
                <div class="row">
                  <div class="main">
                    <a href={`/kunden/vorlagen?bearbeiten=${x.id}`}>
                      <b style="color:var(--ink)">{x.title}</b>
                    </a>
                    {!x.active && <span class="small faint"> · inaktiv</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </>,
    );
  });

  app.post(`/kunden/vorlagen/:tid{${UUID}}`, async (c) => {
    const b = await c.req.parseBody({ all: true });
    const tid = c.req.param('tid');
    const [cur] = await sql<
      { audience: string }[]
    >`select audience from app.document_templates where id = ${tid}`;
    if (cur && cur.audience !== 'kunde')
      return back(c, '/kunden/vorlagen', { fehler: 'Keine Kundenvorlage' });
    try {
      await saveTemplate(sql, tid, {
        title: str(b, 'title') ?? '',
        category: 'Schriftverkehr',
        body: typeof b.body === 'string' ? b.body : '',
        active: b.active === 'on',
        expectedVersion: typeof b.version === 'string' && b.version ? Number(b.version) : null,
        audience: 'kunde',
      });
    } catch (e) {
      if (e instanceof BusinessError)
        return back(c, `/kunden/vorlagen?bearbeiten=${tid}`, { fehler: e.message });
      throw e;
    }
    return back(c, `/kunden/vorlagen?bearbeiten=${tid}`, { ok: 'Vorlage gespeichert.' });
  });

  app.get('/kunden/neu', (c) =>
    c.redirect(
      `/kunden/${randomUUID()}/bearbeiten${c.req.query('interessent') === '1' ? '?interessent=1' : ''}`,
    ),
  );

  const customerCounts = async (id: string): Promise<CustomerCounts> => {
    const [r] = await sql<CustomerCounts[]>`
      select (select count(*)::int from app.contacts where customer_id = ${id}) as contacts,
             (select count(*)::int from app.notes where entity_type = 'customer' and entity_id = ${id}) as notes,
             (select count(*)::int from app.invoices where customer_id = ${id} and status = 'issued')
               + (select count(*)::int from app.legacy_invoices where customer_id = ${id}) as invoices,
             (select count(*)::int from app.sites where customer_id = ${id} and active) as sites,
             (select count(*)::int from app.tasks where entity_type = 'customer' and entity_id = ${id} and status = 'open') as tasks,
             (select count(*)::int from app.open_items where customer_id = ${id} and open_cents <> 0)
             + (select count(*)::int from app.legacy_open_items where customer_id = ${id} and open_cents <> 0) as "openItems",
             (select count(*)::int from app.offers where customer_id = ${id}) as offers,
             (select count(*)::int from app.orders where customer_id = ${id} and status <> 'storniert') as orders,
             (select count(*)::int from app.dunnings where customer_id = ${id}) as dunnings,
             (select count(*)::int from app.file_links l join app.files f on f.id = l.file_id
               where l.entity_type = 'customer' and l.entity_id = ${id} and f.status = 'complete') as files`;
    return r!;
  };

  /** Rendert eine Kundenseite mit Reitern; unbekannte ID → Neuanlage. */
  const customerPage = async (
    c: Context<AppEnv>,
    active: string,
    body: (cust: Customer) => Promise<Child> | Child,
    aside?: (cust: Customer) => Promise<Child> | Child,
  ) => {
    const id = c.req.param('id')!;
    const cust = await getCustomer(sql, id);
    if (!cust) return c.redirect(`/kunden/${id}/bearbeiten`);
    const [content, extra, groups, counts] = await Promise.all([
      body(cust),
      aside ? aside(cust) : null,
      listInvoiceGroups(sql, id),
      customerCounts(id),
    ]);
    return page(
      c,
      cust.name,
      'kunden',
      <CustomerShell
        c={cust}
        counts={counts}
        active={active}
        side={<CustomerSide c={cust} groups={groups} />}
        aside={extra}
      >
        {content}
      </CustomerShell>,
    );
  };

  app.get(`/kunden/:id{${UUID}}`, (c) =>
    customerPage(
      c,
      'uebersicht',
      async (cust) => {
        const years = await customerRevenueYears(sql, cust.id);
        const mode: RevenueMode = c.req.query('umsatz') === 'leistung' ? 'leistung' : 'rechnung';
        const qYear = Number(c.req.query('ab'));
        const fromYear = years.includes(qYear) ? qYear : (years.at(-2) ?? years.at(-1)!);
        const [tasks, ledger, offers, revenue] = await Promise.all([
          listTasks(sql, { status: 'open', entity: { type: 'customer', id: cust.id } }),
          openItemLedger(sql, { customerId: cust.id }),
          listOffers(sql, { customerId: cust.id, status: ['entwurf', 'versendet'] }),
          customerRevenue(sql, cust.id, mode, fromYear),
        ]);
        const fresh = c.req.query('angelegt') === '1';
        return (
          <div class="main-col">
            {fresh && (
              <section class="card next-steps">
                <h3 style="margin-top:0">Wie geht es weiter?</h3>
                <p class="small mut" style="margin:0 0 10px">
                  Freiwillig – der Kunde ist gespeichert. Sie können das auch später über die Reiter machen.
                </p>
                <div class="actions" style="margin:0">
                  <a class="btn" href={`/objekte/neu?kunde=${cust.id}`}>
                    + Objekt anlegen (Adresse wie Kunde)
                  </a>
                  <a class="btn sec" href={`/kunden/${cust.id}/kontakte#kontakt-neu`}>
                    + Ansprechpartner hinzufügen
                  </a>
                  <a class="btn ghost" href={`/kunden/${cust.id}`}>
                    Fertig – so lassen
                  </a>
                </div>
              </section>
            )}
            <TaskBox tasks={tasks} doneLink={`/kunden/${cust.id}/aufgaben?status=done`} />
            <CustomerLedger customerId={cust.id} items={ledger[0]?.items ?? []} today={todayBerlin()} />
            <OpenOffers customerId={cust.id} offers={offers} />
            <RevenuePanel rows={revenue} mode={mode} fromYear={fromYear} years={years} />
          </div>
        );
      },
      async (cust) => {
        const [groups, banks] = await Promise.all([
          listInvoiceGroups(sql, cust.id),
          listCustomerBankAccounts(sql, cust.id),
        ]);
        return (
          <>
            <MapPanel c={cust} />
            <BankPanel customerId={cust.id} accounts={banks} newId={randomUUID()} />
            <GroupSummary customerId={cust.id} groups={groups} />
          </>
        );
      },
    ),
  );

  app.post(`/kunden/:id{${UUID}}/bankkonten/:bid{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    try {
      await saveCustomerBankAccount(
        sql,
        id,
        {
          id: c.req.param('bid'),
          holder: str(b, 'holder') ?? '',
          iban: str(b, 'iban') ?? '',
          bic: str(b, 'bic'),
        },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/kunden/${id}`, { fehler: e.message });
      throw e;
    }
    return back(c, `/kunden/${id}`, { ok: 'Bankkonto gespeichert.' });
  });

  app.post(`/kunden/:id{${UUID}}/bankkonten/:bid{${UUID}}/loeschen`, async (c) => {
    const id = c.req.param('id');
    await deleteCustomerBankAccount(sql, id, c.req.param('bid'), c.get('actor'));
    return back(c, `/kunden/${id}`, { ok: 'Bankkonto entfernt.' });
  });

  app.get(`/kunden/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const cust = await getCustomer(sql, id);
    const form = (
      <CustomerForm
        id={id}
        c={
          cust ?? {
            payment_terms_days: 30,
            invoice_format: 'zugferd',
            customer_no: await suggestCustomerNo(sql),
            status: c.req.query('interessent') === '1' ? 'interessent' : 'kunde',
          }
        }
        isNew={!cust}
        branchField={
          <BranchField
            branches={await branchesFor(c)}
            value={cust?.branch_id}
            selected={c.get('branch')}
            isNew={!cust}
          />
        }
      />
    );
    if (!cust) {
      return page(
        c,
        'Neuer Kunde',
        'kunden',
        <>
          <PageHead title="Neuer Kunde" />
          <div class="card">{form}</div>
        </>,
      );
    }
    // Bearbeiten ohne die Kunden-Reiter (nur Kopf mit Zurück zum Kunden)
    return page(
      c,
      `${cust.name} bearbeiten`,
      'kunden',
      <>
        <PageHead
          title={`${cust.name} bearbeiten`}
          crumbs={[
            ['Kunden', '/kunden'],
            [cust.name, `/kunden/${cust.id}`],
          ]}
        />
        <div class="card">{form}</div>
      </>,
    );
  });

  app.post(`/kunden/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    // Häkchen: nicht angehakt = nicht mitgeschickt → ausdrücklich „aus“, wenn das Feld im Formular war
    if (body.reverse_charge_shown === '1' && body.reverse_charge === undefined) body.reverse_charge = 'false';
    if (body.is_consumer_shown === '1' && body.is_consumer === undefined) body.is_consumer = 'false';
    if (body.is_internal_shown === '1' && body.is_internal === undefined) body.is_internal = 'false';
    const parsed = customerInput.safeParse(
      applyTermsChoice(body, 'terms', {
        days: 'payment_terms_days',
        percent: 'skonto_percent_bp',
        skontoDays: 'skonto_days',
      }),
    );
    if (!parsed.success) throw new BusinessError(parsed.error.issues.map((i) => i.message).join('\n'));
    const wasNew = !(await getCustomer(sql, id));
    try {
      await saveCustomer(sql, id, parsed.data, c.get('actor'), versionOf(body.version));
      await applyBranch(
        sql,
        'customers',
        id,
        typeof body.branch_id === 'string' ? body.branch_id : undefined,
        c.get('branch') ?? null,
        wasNew,
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        throw new BusinessError('Kundennummer ist bereits vergeben');
      throw err;
    }
    // Neuer Kunde: Übersicht mit „Wie geht es weiter?“ (Objekt/Ansprechpartner – freiwillig, Ahmed 02.12.)
    return back(c, wasNew ? `/kunden/${id}?angelegt=1` : `/kunden/${id}`, {
      ok: wasNew ? 'Kunde angelegt.' : 'Kunde gespeichert.',
    });
  });

  app.get(`/kunden/:id{${UUID}}/kontakte`, (c) =>
    customerPage(c, 'kontakte', async (cust) => {
      const contacts = await listContacts(sql, cust.id);
      const editId = c.req.query('bearbeiten');
      return (
        <ContactsPanel
          customerId={cust.id}
          contacts={contacts}
          edit={contacts.find((k) => k.id === editId) ?? null}
          newId={randomUUID()}
        />
      );
    }),
  );

  app.post(`/kunden/:id{${UUID}}/kontakte/:kid{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const parsed = contactInput.safeParse(await c.req.parseBody());
    if (!parsed.success) throw new BusinessError(parsed.error.issues.map((i) => i.message).join('\n'));
    await saveContact(sql, c.req.param('kid'), id, parsed.data);
    return back(c, `/kunden/${id}/kontakte`, { ok: 'Kontakt gespeichert.' });
  });

  app.post(`/kunden/:id{${UUID}}/kontakte/:kid{${UUID}}/loeschen`, async (c) => {
    await deleteContact(sql, c.req.param('kid'));
    return back(c, `/kunden/${c.req.param('id')}/kontakte`, { ok: 'Kontakt gelöscht.' });
  });

  const tasksRoute = (
    base: string,
    type: 'customer' | 'site',
    shell: typeof customerPage,
    label: (e: never) => string,
  ) => {
    app.get(`${base}/:id{${UUID}}/aufgaben`, (c) =>
      shell(c, 'aufgaben', async (e: { id: string }) => {
        const status = c.req.query('status') === 'done' ? 'done' : 'open';
        return (
          <>
            <TaskBox
              tasks={await listTasks(sql, { status, entity: { type, id: e.id }, onlyFor: taskViewerOf(c) })}
              title={status === 'done' ? 'Erledigte Aufgaben' : 'Offene Aufgaben'}
              doneLink={`${base}/${e.id}/aufgaben?status=done`}
            />
            <TaskForm
              newId={randomUUID()}
              entity={{ type, id: e.id, label: label(e as never) }}
              back={`${base}/${e.id}/aufgaben`}
              users={await assigneeOptions(sql)}
              title={c.req.query('titel')}
            />
            {type === 'site' && (
              <form method="post" action={`/objekte/${e.id}/anlaufplan`} class="card">
                <h3 style="margin-top:0">Anlaufplan (Objektübernahme)</h3>
                <p class="small mut" style="margin-top:0">
                  Legt {STARTUP_STEPS.length} Aufgaben für die Objektleitung an – von der Begehung (3 Wochen
                  vorher) über Raumbuch, Personal, Schlüssel, Unterweisung und QR-Aushang bis zur ersten
                  Qualitätskontrolle und dem Abstimmungsgespräch nach 30 Tagen. Erneut erstellen verschiebt
                  nur offene Schritte.
                </p>
                <div class="actions" style="margin:0">
                  <label for="start" class="small" style="margin:0">
                    Leistungsbeginn
                  </label>
                  <input id="start" type="date" name="start" required style="max-width:170px" />
                  <button class="btn sec sm">Anlaufplan erstellen</button>
                </div>
              </form>
            )}
          </>
        );
      }),
    );
  };

  app.post(`/objekte/:id{${UUID}}/anlaufplan`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const r = await createStartupPlan(sql, id, String(b.start ?? ''), c.get('actor'));
    return back(c, `/objekte/${id}/aufgaben`, {
      ok: r.created
        ? `${r.created} Aufgaben angelegt.`
        : 'Anlaufplan aktualisiert (offene Schritte verschoben).',
    });
  });

  registerNoteRoutes(ctx, '/kunden', 'customer', customerPage);
  tasksRoute('/kunden', 'customer', customerPage, (e: Customer) => e.name);

  app.get(`/kunden/:id{${UUID}}/rechnungen`, (c) =>
    customerPage(c, 'rechnungen', async (cust) => (
      <>
        <EntityInvoices
          rows={await entityInvoices(sql, { customerId: cust.id })}
          months={await invoiceMonths(sql, { customerId: cust.id })}
          showSite
          newHref={`/neu?typ=rechnung&kunde=${cust.id}`}
          showAll={c.req.query('alle') === '1'}
        />
      </>
    )),
  );

  app.get(`/kunden/:id{${UUID}}/objekte`, (c) =>
    customerPage(c, 'objekte', async (cust) => (
      <>
        <div class="actions" style="margin-top:0">
          <a class="btn sm" href={`/neu?typ=objekt&kunde=${cust.id}`}>
            + Objekt anlegen
          </a>
        </div>
        {await (async () => {
          // inaktive Objekte ausblenden (Ahmed 17.10.); Standard: nur aktive
          const all = await listSites(sql, cust.id);
          const st = c.req.query('status') ?? 'aktiv';
          const n = {
            aktiv: all.filter((x) => x.active).length,
            inaktiv: all.filter((x) => !x.active).length,
          };
          const rows = st === 'alle' ? all : all.filter((x) => x.active === (st !== 'inaktiv'));
          const href = (v: string) => `/kunden/${cust.id}/objekte?status=${v}`;
          return (
            <>
              <div class="chips">
                <a href={href('aktiv')} class={st === 'aktiv' ? 'on' : ''}>
                  Aktiv<span class="n">{n.aktiv}</span>
                </a>
                <a href={href('inaktiv')} class={st === 'inaktiv' ? 'on' : ''}>
                  Inaktiv<span class="n">{n.inaktiv}</span>
                </a>
                <a href={href('alle')} class={st === 'alle' ? 'on' : ''}>
                  Alle<span class="n">{all.length}</span>
                </a>
              </div>
              <SiteTable sites={rows} />
            </>
          );
        })()}
      </>
    )),
  );

  // Einzelaufträge (Ahmed 09.10.: neben Objekten, mit Summe – keine eigene Seite)
  app.get(`/kunden/:id{${UUID}}/auftraege`, (c) =>
    customerPage(c, 'auftraege', async (cust) => (
      <CustomerOrders
        customerId={cust.id}
        rows={await listOrders(sql, { customerId: cust.id })}
        status={c.req.query('status') ?? ''}
      />
    )),
  );

  // Rechnungsgruppen: mehrere Objekte → eine Sammelrechnung im Monatslauf
  app.get(`/kunden/:id{${UUID}}/rechnungsgruppen`, (c) =>
    customerPage(c, 'rechnungsgruppen', async (cust) => {
      const [groups, sites] = await Promise.all([listInvoiceGroups(sql, cust.id), listSites(sql, cust.id)]);
      const editId = c.req.query('bearbeiten');
      const isNew = c.req.query('neu') === '1';
      const g = groups.find((x) => x.id === editId) ?? null;
      const zuordnung = c.req.query('ansicht') === 'zuordnung' && groups.length > 0;
      const showForm = !zuordnung && (!!g || isNew || !groups.length);
      // Vorlage für eine neue Gruppe: Einstellungen der ersten Gruppe übernehmen (Format, Zahlungsziel, Skonto …)
      const tpl = g ?? groups.find((x) => x.active) ?? null;
      const formId = g?.id ?? randomUUID();
      const groupOf = new Map(groups.flatMap((x) => x.site_ids.map((sid) => [sid, x] as const)));
      return (
        <>
          {!showForm && !zuordnung && (
            <>
              <div class="actions" style="margin-top:0">
                <a class="btn" href={`/kunden/${cust.id}/rechnungsgruppen?neu=1`}>
                  + Rechnungsgruppe anlegen
                </a>
                {groups.length > 1 && sites.length > 0 && (
                  <a class="btn sec" href={`/kunden/${cust.id}/rechnungsgruppen?ansicht=zuordnung`}>
                    Objekte den Gruppen zuordnen
                  </a>
                )}
                <span class="small mut" style="flex-basis:100%">
                  Eine Rechnungsgruppe = Rechnungseinstellungen (Adresse, E-Mails, Format, Leitweg-ID,
                  Zahlungsziel, Skonto). Jedes Objekt gehört zu genau einer Gruppe. „Sammelrechnung“ = alle
                  Objekte der Gruppe auf einer Rechnung, sonst eine Rechnung je Objekt.
                </span>
              </div>
              {groups.map((x) => (
                <div class="card rg-card" style={x.active ? '' : 'opacity:.6'}>
                  <div class="rg-head">
                    <b>{x.name}</b>
                    {x.combine ? (
                      <span class="badge info">Sammelrechnung</span>
                    ) : (
                      <span class="badge muted">je Objekt eine Rechnung</span>
                    )}
                    {!x.active && <span class="badge">inaktiv</span>}
                    <a class="btn sm sec" href={`/kunden/${cust.id}/rechnungsgruppen?bearbeiten=${x.id}`}>
                      Bearbeiten
                    </a>
                  </div>
                  <dl class="rg-facts">
                    <dt>Rechnung an</dt>
                    <dd>
                      {x.bill_name
                        ? `${x.bill_name}, ${x.bill_street ?? ''}, ${x.bill_postal_code ?? ''} ${x.bill_city ?? ''}`
                        : 'Kundenadresse'}
                    </dd>
                    <dt>Format / Versand</dt>
                    <dd>
                      {FORMAT_LABEL[x.bill_format]}
                      {x.delivery_channel === 'portal'
                        ? ` · Portal ${x.portal_name ?? ''}`
                        : x.delivery_channel === 'keiner'
                          ? ' · kein Versand (gilt mit Ausstellen als versendet)'
                          : ' · E-Mail'}
                      {x.single_file ? ' · eine Datei je E-Mail' : ''}
                    </dd>
                    <dt>E-Mail</dt>
                    <dd>
                      {x.bill_emails.length ? (
                        x.bill_emails.join(', ')
                      ) : (
                        <span style="color:var(--err)">keine Rechnungs-E-Mail</span>
                      )}
                    </dd>
                    {x.buyer_reference && (
                      <>
                        <dt>Leitweg-ID</dt>
                        <dd>{x.buyer_reference}</dd>
                      </>
                    )}
                    <dt>Zahlung</dt>
                    <dd>
                      {x.bill_payment_terms_days != null ? `${x.bill_payment_terms_days} Tage` : 'wie Kunde'}
                      {x.bill_skonto_percent_bp
                        ? ` · ${String(x.bill_skonto_percent_bp / 100).replace('.', ',')} % Skonto in ${x.bill_skonto_days} Tagen`
                        : ''}
                    </dd>
                    {x.order_reference && (
                      <>
                        <dt>Bestellnr.</dt>
                        <dd>{x.order_reference}</dd>
                      </>
                    )}
                  </dl>
                  {x.site_names.length ? (
                    <details class="rg-sites">
                      <summary>
                        {x.site_names.length} {x.site_names.length === 1 ? 'Objekt' : 'Objekte'}
                      </summary>
                      <div class="small">{x.site_names.join(' · ')}</div>
                    </details>
                  ) : (
                    <div class="small mut">noch keine Objekte</div>
                  )}
                </div>
              ))}
              <style
                dangerouslySetInnerHTML={{
                  __html:
                    '.rg-card{max-width:900px;padding:14px 18px;margin-bottom:10px}' +
                    '.rg-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}.rg-head b{font-size:16px}.rg-head .btn{margin-left:auto}' +
                    '.rg-facts{display:grid;grid-template-columns:130px 1fr;gap:3px 12px;margin:0 0 8px;font-size:13.5px}.rg-facts dt{color:var(--mut)}.rg-facts dd{margin:0}' +
                    '.rg-sites summary{cursor:pointer;font-size:13px;color:var(--brand)}.rg-sites div{margin-top:6px;color:var(--mut)}' +
                    '@media(max-width:600px){.rg-facts{grid-template-columns:1fr}}',
                }}
              />
            </>
          )}
          {zuordnung && (
            <form method="post" action={`/kunden/${cust.id}/rechnungsgruppen-zuordnung`} class="card">
              <h3 style="margin-top:0">Objekte den Rechnungsgruppen zuordnen</h3>
              <p class="small mut" style="margin-top:0">
                Je Objekt die Gruppe wählen und einmal speichern. Gilt für künftige Rechnungen; bereits
                erstellte Entwürfe bleiben, wie sie sind.
              </p>
              <input
                type="search"
                placeholder="Objekt suchen (Name oder Nummer)"
                data-filter-list=".rg-map tbody tr"
                style="max-width:360px;margin-bottom:8px"
              />
              <div class="tbl">
                <table class="rg-map">
                  <thead>
                    <tr>
                      <th>Nr.</th>
                      <th>Objekt</th>
                      <th>Rechnungsgruppe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sites.map((st) => (
                      <tr>
                        <td class="small">{st.site_no}</td>
                        <td>
                          {st.name}
                          {!st.active && <span class="small mut"> (inaktiv)</span>}
                        </td>
                        <td>
                          <select name={`g_${st.id}`} data-nosearch style="max-width:320px">
                            {groups
                              .filter((x) => x.active || x.id === groupOf.get(st.id)?.id)
                              .map((x) => (
                                <option value={x.id} selected={groupOf.get(st.id)?.id === x.id}>
                                  {x.name}
                                  {x.combine ? ' (Sammelrechnung)' : ''}
                                </option>
                              ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div class="actions form-foot">
                <button class="btn">Zuordnung speichern</button>
                <a class="btn sec" href={`/kunden/${cust.id}/rechnungsgruppen`}>
                  Abbrechen
                </a>
              </div>
            </form>
          )}
          {showForm && (
            <form
              method="post"
              action={`/kunden/${cust.id}/rechnungsgruppen/${formId}`}
              class="card"
              style="max-width:820px;margin-top:16px"
              data-version={String(g?.version ?? '')}
            >
              <h3 style="margin-top:0">
                {g ? `Rechnungsgruppe „${g.name}“ bearbeiten` : 'Neue Rechnungsgruppe'}
                {groups.length > 0 && (
                  <a
                    class="small"
                    href={`/kunden/${cust.id}/rechnungsgruppen`}
                    style="font-weight:400;margin-left:10px"
                  >
                    ← alle Gruppen
                  </a>
                )}
              </h3>
              <input type="hidden" name="version" value={String(g?.version ?? '')} />
              <div class="grid">
                <div>
                  <label for="g-name">Name *</label>
                  <input
                    id="g-name"
                    name="name"
                    value={g?.name ?? ''}
                    required
                    placeholder="z. B. Schulen Süd"
                  />
                </div>
                <div class="chk">
                  <input type="checkbox" id="g-combine" name="combine" checked={!!g?.combine} />
                  <label for="g-combine">Sammelrechnung: alle Objekte dieser Gruppe auf einer Rechnung</label>
                </div>
              </div>
              <div class="section-title">Rechnung an</div>
              <div class="grid">
                <div class="chk">
                  <input type="checkbox" id="g-own-addr" data-reveal="#g-addr" checked={!!g?.bill_name} />
                  <label for="g-own-addr">
                    Abweichende Rechnungsadresse (sonst {cust.name}, {cust.street}, {cust.postal_code}{' '}
                    {cust.city})
                  </label>
                </div>
              </div>
              <div id="g-addr" hidden={!g?.bill_name}>
                <AddressBlock
                  id="g-block"
                  label="Rechnungsanschrift *"
                  value={
                    g?.bill_name
                      ? {
                          name: g.bill_name,
                          name2: g.bill_name2,
                          street: g.bill_street ?? '',
                          postalCode: g.bill_postal_code ?? '',
                          city: g.bill_city ?? '',
                        }
                      : {
                          name: cust.name,
                          name2: cust.name2,
                          street: cust.street,
                          postalCode: cust.postal_code,
                          city: cust.city,
                        }
                  }
                />
              </div>
              <div class="grid" style="margin-top:10px">
                <div>
                  <label for="g-contact">Ansprechpartner</label>
                  <input
                    id="g-contact"
                    name="bill_contact_name"
                    value={(g ?? tpl)?.bill_contact_name ?? ''}
                  />
                </div>
                <div>
                  <label for="g-emails">Rechnungs-E-Mails (mehrere mit Komma)</label>
                  <input
                    id="g-emails"
                    name="bill_emails"
                    value={(g?.bill_emails ?? tpl?.bill_emails ?? []).join(', ')}
                  />
                </div>
                <div class="chk">
                  <input
                    type="checkbox"
                    id="g-own-dun"
                    data-reveal="#g-dun"
                    checked={!!g?.dunning_emails?.length}
                  />
                  <label for="g-own-dun">Mahnungen an andere E-Mail-Adressen senden</label>
                </div>
              </div>
              <div class="grid" id="g-dun" hidden={!g?.dunning_emails?.length} style="margin-top:10px">
                <div>
                  <label for="g-dunning">E-Mails für Mahnungen</label>
                  <input id="g-dunning" name="dunning_emails" value={(g?.dunning_emails ?? []).join(', ')} />
                </div>
              </div>
              <div class="section-title">Rechnungseinstellungen</div>
              <div class="grid">
                <div>
                  <label for="g-format">Rechnungsformat *</label>
                  <select id="g-format" name="bill_format">
                    {(['zugferd', 'xrechnung', 'pdf'] as const).map((f) => (
                      <option value={f} selected={(g ?? tpl)?.bill_format === f}>
                        {FORMAT_LABEL[f]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label for="g-leitweg">Leitweg-ID (Behörden)</label>
                  <input
                    id="g-leitweg"
                    name="buyer_reference"
                    value={(g ?? tpl)?.buyer_reference ?? ''}
                    placeholder="z. B. 09162000-12345-67"
                  />
                </div>
                <div>
                  <label for="g-channel">Versandweg</label>
                  <select
                    id="g-channel"
                    name="delivery_channel"
                    onchange="document.getElementById('g-portal-box').hidden=this.value!=='portal'"
                  >
                    <option value="email" selected={g?.delivery_channel !== 'portal'}>
                      E-Mail an die Rechnungs-E-Mails
                    </option>
                    <option value="portal" selected={g?.delivery_channel === 'portal'}>
                      Portal des Kunden (wir laden hoch)
                    </option>
                    <option value="keiner" selected={g?.delivery_channel === 'keiner'}>
                      Kein Versand – gilt mit dem Ausstellen als versendet
                    </option>
                  </select>
                </div>
                <div>
                  <label for="g-single">Eine Datei je E-Mail</label>
                  <div>
                    <label style="font-weight:normal">
                      <input id="g-single" type="checkbox" name="single_file" checked={!!g?.single_file} />{' '}
                      Rechnung und Anlagen (Arbeitsscheine, Stundennachweise …) in genau einer Datei senden
                    </label>
                    <div class="muted" style="font-size:12px">
                      Für Empfänger wie die Deutsche Bahn (e-invoicing@deutschebahn.com), die nur einen Anhang
                      je E-Mail annehmen. PDF: Anlagen als weitere Seiten · ZUGFeRD: Anlagen als Seiten der
                      PDF · XRechnung: Rechnungs-PDF und Anlagen im XML eingebettet (KoSIT-geprüft). Mail ohne
                      Logo-Bilder.
                    </div>
                  </div>
                </div>
                <div id="g-portal-box" hidden={g?.delivery_channel !== 'portal'}>
                  <label for="g-portal">Name / Adresse des Portals</label>
                  <input
                    id="g-portal"
                    name="portal_name"
                    value={g?.portal_name ?? ''}
                    placeholder="z. B. E-Rechnungsportal des Bundes (ZRE)"
                  />
                </div>
                <div>
                  <label for="g-supplier">Unsere Lieferantennummer</label>
                  <input id="g-supplier" name="bill_supplier_no" value={(g ?? tpl)?.bill_supplier_no ?? ''} />
                </div>
                <div>
                  <label for="g-order">Bestellnummer</label>
                  <input id="g-order" name="order_reference" value={g?.order_reference ?? ''} />
                </div>
                <PaymentTermsField
                  id="g-terms"
                  name="bill_terms"
                  names={{
                    days: 'bill_payment_terms_days',
                    percent: 'bill_skonto_percent_bp',
                    skontoDays: 'bill_skonto_days',
                  }}
                  value={(() => {
                    const x = g ?? tpl;
                    const days = x?.bill_payment_terms_days ?? cust.payment_terms_days;
                    if (days == null) return null;
                    return x
                      ? {
                          days,
                          skontoBp: x.bill_skonto_percent_bp ?? null,
                          skontoDays: x.bill_skonto_days ?? null,
                        }
                      : {
                          days,
                          skontoBp: cust.skonto_percent_bp ?? null,
                          skontoDays: cust.skonto_days ?? null,
                        };
                  })()}
                />
              </div>
              <div class="section-title">Objekte in dieser Gruppe</div>
              {(() => {
                const members = sites.filter((st) => !!g && groupOf.get(st.id)?.id === g.id);
                const others = sites.filter((st) => !(g && groupOf.get(st.id)?.id === g.id));
                return (
                  <>
                    {members.map((st) => (
                      <input type="hidden" name="site" value={st.id} />
                    ))}
                    <p class="small" style="margin:0 0 6px">
                      {members.length ? (
                        <>
                          <b>{members.length}</b> {members.length === 1 ? 'Objekt' : 'Objekte'}:{' '}
                          <span class="mut">
                            {members
                              .slice(0, 8)
                              .map((st) => st.name)
                              .join(', ')}
                            {members.length > 8 ? ` und ${members.length - 8} weitere` : ''}
                          </span>
                        </>
                      ) : (
                        <span class="mut">noch keine Objekte</span>
                      )}
                      {groups.length > 1 && (
                        <>
                          {' '}
                          ·{' '}
                          <a href={`/kunden/${cust.id}/rechnungsgruppen?ansicht=zuordnung`}>
                            Zuordnung ändern
                          </a>
                        </>
                      )}
                    </p>
                    {others.length > 0 && (
                      <details open={!g && others.length <= 12}>
                        <summary class="small" style="cursor:pointer;color:var(--brand)">
                          Weitere Objekte in diese Gruppe holen ({others.length})
                        </summary>
                        <input
                          type="search"
                          placeholder="Objekt suchen"
                          data-filter-list=".rg-pick label"
                          style="max-width:320px;margin:8px 0"
                        />
                        <div
                          class="rg-pick"
                          style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:2px 14px;max-height:320px;overflow:auto"
                        >
                          {others.map((st) => (
                            <label class="chk" style="margin:0">
                              <input type="checkbox" name="site" value={st.id} />
                              {st.name} <span class="mut small">{st.site_no}</span>
                              {groupOf.get(st.id) && (
                                <span class="small mut"> · jetzt {groupOf.get(st.id)!.name}</span>
                              )}
                            </label>
                          ))}
                        </div>
                      </details>
                    )}
                  </>
                );
              })()}
              <div class="section-title">Texte auf der Rechnung</div>
              <div class="grid">
                <div class="chk">
                  <input
                    type="checkbox"
                    id="g-own-text"
                    data-reveal="#g-texts"
                    checked={!!(g?.intro_text || g?.closing_text)}
                  />
                  <label for="g-own-text">Eigener Kopf- und Fußtext (sonst Standardtexte)</label>
                </div>
              </div>
              <div
                class="grid"
                id="g-texts"
                hidden={!(g?.intro_text || g?.closing_text)}
                style="margin-top:10px"
              >
                <div>
                  <label for="g-intro">Kopftext</label>
                  <textarea id="g-intro" name="intro_text" rows={3}>
                    {g?.intro_text ??
                      'Sehr geehrte Damen und Herren,\nwir berechnen unsere Leistungen wie folgt:'}
                  </textarea>
                </div>
                <div>
                  <label for="g-closing">Fußtext</label>
                  <textarea id="g-closing" name="closing_text" rows={3}>
                    {g?.closing_text ?? ''}
                  </textarea>
                </div>
              </div>
              <div class="grid" style="margin-top:10px">
                <div>
                  <label for="g-note">Notiz (intern)</label>
                  <input id="g-note" name="note" value={g?.note ?? ''} />
                </div>
                <div class="chk">
                  <input type="checkbox" id="g-active" name="active" checked={g ? g.active : true} />
                  <label for="g-active">aktiv</label>
                </div>
              </div>
              <div class="formfoot">
                <a class="btn sec" href={`/kunden/${cust.id}/rechnungsgruppen`}>
                  Abbrechen
                </a>
                <button class="btn">{g ? 'Speichern' : 'Rechnungsgruppe anlegen'}</button>
              </div>
            </form>
          )}
        </>
      );
    }),
  );

  app.post(`/kunden/:id{${UUID}}/rechnungsgruppen-zuordnung`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const current = new Map(
      (
        await sql<{ id: string; invoice_group_id: string | null }[]>`
          select id, invoice_group_id from app.sites where customer_id = ${id}`
      ).map((r) => [r.id, r.invoice_group_id]),
    );
    let n = 0;
    for (const [k, v] of Object.entries(b)) {
      const m = /^g_([0-9a-f-]{36})$/.exec(k);
      if (!m || typeof v !== 'string' || !/^[0-9a-f-]{36}$/.test(v)) continue;
      if (!current.has(m[1]!) || current.get(m[1]!) === v) continue;
      await setSiteInvoiceGroup(sql, m[1]!, v, c.get('actor'));
      n++;
    }
    return back(c, `/kunden/${id}/rechnungsgruppen`, {
      ok: n ? `${n} ${n === 1 ? 'Objekt' : 'Objekte'} neu zugeordnet.` : 'Keine Änderung.',
    });
  });

  app.post(`/kunden/:id{${UUID}}/rechnungsgruppen/:gid{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const gid = c.req.param('gid');
    const b = await c.req.parseBody({ all: true });
    const [exists] = await sql`select 1 from app.invoice_groups where id = ${gid}`;
    const formUrl = `/kunden/${id}/rechnungsgruppen?${exists ? `bearbeiten=${gid}` : 'neu=1'}`;
    const parsed = groupBillingInput.safeParse(
      applyTermsChoice(b, 'bill_terms', {
        days: 'bill_payment_terms_days',
        percent: 'bill_skonto_percent_bp',
        skontoDays: 'bill_skonto_days',
      }),
    );
    if (!parsed.success)
      return back(c, formUrl, {
        fehler: parsed.error.issues[0]?.message ?? 'Eingabe prüfen',
      });
    try {
      await saveInvoiceGroup(
        sql,
        gid,
        {
          customerId: id,
          name: str(b, 'name') ?? '',
          combine: b.combine === 'on',
          billing: parsed.data,
          orderReference: str(b, 'order_reference'),
          note: str(b, 'note'),
          introText: str(b, 'intro_text'),
          closingText: str(b, 'closing_text'),
          active: b.active === 'on',
          siteIds: arr(b, 'site').filter((x) => /^[0-9a-f-]{36}$/.test(x)),
          expectedVersion: typeof b.version === 'string' && b.version !== '' ? Number(b.version) : null,
        },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) return back(c, formUrl, { fehler: e.message });
      throw e;
    }
    return back(c, `/kunden/${id}/rechnungsgruppen`, { ok: 'Rechnungsgruppe gespeichert.' });
  });

  app.get(`/kunden/:id{${UUID}}/offene-posten`, (c) =>
    customerPage(c, 'op', async (cust) => (
      <>
        <OpenItemsTable
          items={[...(await listOpenItems(sql, cust.id)), ...(await listLegacyOpenItems(sql, cust.id))].sort(
            (a, b) =>
              a.due_date.localeCompare(b.due_date) ||
              a.number.localeCompare(b.number, 'de', { numeric: true }),
          )}
        />
      </>
    )),
  );

  app.get(`/kunden/:id{${UUID}}/angebote`, (c) =>
    customerPage(c, 'angebote', async (cust) => (
      <>
        <div class="actions" style="margin-top:0">
          <a class="btn sm" href={`/neu?typ=angebot&kunde=${cust.id}`}>
            + Angebot für diesen Kunden
          </a>
        </div>
        <OfferTable rows={await listOffers(sql, { customerId: cust.id })} showCustomer={false} />
      </>
    )),
  );

  app.get(`/kunden/:id{${UUID}}/mahnungen`, (c) =>
    customerPage(c, 'mahnungen', async (cust) => {
      const list = await listDunnings(sql, cust.id);
      return (
        <div class="tbl">
          <table>
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Stufe</th>
                <th>Datum</th>
                <th class="r">Betrag</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr>
                  <td colspan={5}>
                    <div class="empty">
                      Keine Mahnungen{cust.dunning_block ? ' – Mahnsperre gesetzt' : ''}.
                    </div>
                  </td>
                </tr>
              )}
              {list.map((d) => (
                <tr>
                  <td>
                    <a href={`/mahnungen/${d.id}`}>{d.number}</a>
                  </td>
                  <td>{d.title}</td>
                  <td>{dateDe(d.issue_date)}</td>
                  <td class="r">{euro(d.total_cents)}</td>
                  <td>{d.status === 'versendet' ? 'Versendet' : 'Erstellt'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }),
  );

  const CUSTOMER_DOC_CATEGORIES = [
    { name: 'Vertrag', hint: 'Reinigungsvertrag, Rahmenvertrag, Nachträge, Kündigung' },
    { name: 'Leistungsverzeichnis', hint: 'LV, Reinigungsplan, Raumbuch des Kunden' },
    { name: 'Angebot & Ausschreibung', hint: 'Vergabeunterlagen, eigene Angebote, Zuschlag' },
    { name: 'Schriftverkehr', hint: 'Briefe und E-Mails an/vom Kunden' },
    { name: 'Protokolle & Abnahmen', hint: 'Begehungen, Abnahmen, Reklamationen, Qualitätsberichte' },
    { name: 'Rechnungen & Belege', hint: 'Bestellungen, Leistungsnachweise, Zahlungsbelege' },
    { name: 'Sonstiges', hint: 'Alles andere' },
  ];

  // Personaleinsatzliste mit Mindestlohnbestätigung (Ahmed 12.11.2026, Vorlage VD-PE-2026-V1) – nur Büro
  const staffListInput = (c: Context<AppEnv>, id: string): StaffListInput => {
    const q = (k: string) => (c.req.query(k) ?? '').trim();
    const sitesQ = c.req.queries('objekt_id') ?? [];
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const mb = monthBounds(todayBerlin().slice(0, 7));
    return {
      customerId: id,
      siteIds: sitesQ.filter((x) => /^[0-9a-f-]{36}$/i.test(x)),
      from: iso.test(q('von')) ? q('von') : mb.start,
      to: iso.test(q('bis')) ? q('bis') : mb.end,
      leistung: q('leistung').slice(0, 500),
      geltung: q('geltung').slice(0, 1000),
      sign: q('unterschrift') === 'mitarbeiter' ? 'mitarbeiter' : 'firma',
      employeeIds: [...new Set((c.req.queries('ma') ?? []).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))],
      parts: (['liste', 'mindestlohn'] as const).filter((t) => (c.req.queries('teil') ?? []).includes(t)),
      ort: q('ort').slice(0, 100),
      datum: iso.test(q('datum')) ? q('datum') : todayBerlin(),
    };
  };
  app.get(`/kunden/:id{${UUID}}/personaleinsatzliste`, async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro');
    const id = c.req.param('id');
    const mb = monthBounds(todayBerlin().slice(0, 7));
    const iso = /^\d{4}-\d{2}-\d{2}$/;
    const von = iso.test(c.req.query('von') ?? '') ? c.req.query('von')! : mb.start;
    const bis = iso.test(c.req.query('bis') ?? '') ? c.req.query('bis')! : mb.end;
    const want = c.req.query('objekt') ?? 'alle';
    const sites = await sql<{ id: string; site_no: string; name: string; street: string | null }[]>`
      select id, site_no, name, street from app.sites where customer_id = ${id} and active order by site_no`;
    const siteIds =
      want === 'alle' ? sites.map((s) => s.id) : sites.filter((s) => s.id === want).map((s) => s.id);
    const def = await staffListDefaults(sql, id, siteIds);
    const used = await loadStaff(sql, await staffAtSites(sql, siteIds, von, bis));
    const others = await sql<{ id: string; label: string }[]>`
      select id, last_name || ', ' || first_name || ' (' || personnel_no || ')' as label from app.employees
       where status = 'aktiv' and not (id = any(${used.map((u) => u.id)}::uuid[]))
       order by last_name, first_name`;
    const fmt = (x: string | null) => (x ? formatDateDe(x) : '–');
    return customerPage(c, 'dokumente', () => (
      <>
        <div class="card">
          <h2 style="margin-top:0">Personaleinsatzliste mit Mindestlohnbestätigung</h2>
          <p class="help">
            Eingesetzte Mitarbeitende kommen aus der Einsatzplanung, Vertretungen und erfassten Zeiten des
            Zeitraums. Alle Angaben sind vorbelegt und änderbar; weitere Mitarbeitende lassen sich dazuwählen.
          </p>
          <form
            method="get"
            action={`/kunden/${id}/personaleinsatzliste`}
            class="actions"
            style="align-items:end"
          >
            <label>
              Objekt
              <select name="objekt">
                <option value="alle">alle aktiven Objekte ({sites.length})</option>
                {sites.map((s) => (
                  <option value={s.id} selected={s.id === want}>
                    {s.site_no} · {s.name}
                    {s.street ? ` – ${s.street}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Zeitraum von
              <input type="date" name="von" value={von} />
            </label>
            <label>
              bis
              <input type="date" name="bis" value={bis} />
            </label>
            <button class="btn sec" type="submit">
              Anzeigen
            </button>
          </form>
        </div>
        <form
          method="get"
          action={`/kunden/${id}/personaleinsatzliste.pdf`}
          target="_blank"
          class="card"
          data-noskip
        >
          {siteIds.map((s) => (
            <input type="hidden" name="objekt_id" value={s} />
          ))}
          <input type="hidden" name="von" value={von} />
          <input type="hidden" name="bis" value={bis} />
          <h3 style="margin-top:0">Angaben im Kopf</h3>
          <div class="grid">
            <label for="pe-l">Leistung / Baustelle</label>
            <input id="pe-l" name="leistung" value={def.leistung} />
            <label for="pe-g">Geltungsbereich</label>
            <textarea
              id="pe-g"
              name="geltung"
              rows={2}
              placeholder="z. B. Unterhaltsreinigung Gebäude A–C, Los 2"
            ></textarea>
            <label for="pe-u">Unterschrift</label>
            <select id="pe-u" name="unterschrift">
              <option value="firma">durch die Firma (Stempel und Unterschrift Arbeitgeber)</option>
              <option value="mitarbeiter">
                jede/r Mitarbeiter/in einzeln (Datum + Unterschrift je Zeile)
              </option>
            </select>
            <label for="pe-o">Ort</label>
            <input id="pe-o" name="ort" value="" placeholder="leer = Firmensitz laut Firmendaten" />
            <label for="pe-d">Datum</label>
            <input id="pe-d" type="date" name="datum" value={todayBerlin()} />
          </div>
          <h3>Eingesetzte Mitarbeiter ({used.length})</h3>
          {used.length ? (
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>Name, Vorname</th>
                  <th>Personal-Nr.</th>
                  <th>Geburtsdatum</th>
                </tr>
              </thead>
              <tbody>
                {used.map((u) => (
                  <tr>
                    <td>
                      <input type="checkbox" name="ma" value={u.id} checked aria-label={u.name} />
                    </td>
                    <td>{u.name}</td>
                    <td>{u.personnel_no}</td>
                    <td>{fmt(u.birth_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p class="empty">
              Im Zeitraum ist an diesen Objekten niemand eingeplant – bitte unten auswählen.
            </p>
          )}
          <div data-multi="ma" style="margin-top:10px">
            <div class="multi-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px"></div>
            <label>
              Weitere Mitarbeiter hinzufügen
              <select>
                <option value="">+ Mitarbeiter auswählen …</option>
                {others.map((o) => (
                  <option value={o.id}>{o.label}</option>
                ))}
              </select>
            </label>
          </div>
          <h3>Teile</h3>
          <label style="display:flex;gap:8px;align-items:center;font-weight:400">
            <input type="checkbox" name="teil" value="liste" checked /> Personaleinsatzliste
          </label>
          <label style="display:flex;gap:8px;align-items:center;font-weight:400">
            <input type="checkbox" name="teil" value="mindestlohn" checked /> Mindestlohnbestätigung (Anlage)
          </label>
          <p class="small mut">
            Datenschutz: Geburtsdatum und Personalnummer nur weitergeben, wenn der Auftraggeber sie zur
            Prüfung braucht (z. B. Zutritt, § 13 MiLoG). Die Bestätigung „Mindestlohn eingehalten“ muss
            stimmen.
          </p>
          <div class="actions">
            <button class="btn" type="submit">
              <Icon name="download" /> PDF erstellen
            </button>
            <button
              class="btn sec"
              type="submit"
              formaction={`/kunden/${id}/personaleinsatzliste.docx`}
              formtarget="_self"
            >
              Als Word herunterladen
            </button>
          </div>
        </form>
      </>
    ));
  });
  app.get(`/kunden/:id{${UUID}}/personaleinsatzliste.pdf`, async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro');
    const { pdf, name } = await staffListPdf(sql, staffListInput(c, c.req.param('id')));
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    });
  });
  app.get(`/kunden/:id{${UUID}}/personaleinsatzliste.docx`, async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro');
    const { data, name } = await staffListDocx(sql, staffListInput(c, c.req.param('id')));
    return c.body(data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    });
  });

  // Verträge beim Kunden (Ahmed 20.10.): Vertrag bezieht sich auf ein Objekt (Leistungen, Einsatzort) → Objekt wählen
  app.get(`/kunden/:id{${UUID}}/vertrag`, async (c) => {
    const id = c.req.param('id');
    const art = c.req.query('art') === 'aue' ? 'aue' : 'reinigung';
    const sites = await sql<{ id: string; site_no: string; name: string; address: string }[]>`
      select id, site_no, name, concat_ws(', ', street, nullif(concat_ws(' ', postal_code, city), '')) as address
        from app.sites where customer_id = ${id} and active order by site_no`;
    if (sites.length === 1) return c.redirect(`/objekte/${sites[0]!.id}/vertrag?art=${art}`);
    const label = art === 'aue' ? 'Arbeitnehmerüberlassungsvertrag' : 'Reinigungsvertrag';
    return customerPage(c, 'dokumente', () => (
      <div class="card">
        <h2 style="margin-top:0">{label} – für welches Objekt?</h2>
        <p class="help">
          Der Vertrag gilt für ein Objekt (Leistungsverzeichnis, Einsatzort). Bitte das Objekt wählen.
        </p>
        {sites.length ? (
          <table>
            <tbody>
              {sites.map((s) => (
                <tr>
                  <td>
                    <b>{s.name}</b> <span class="mut small">({s.site_no})</span>
                    <div class="mut small">{s.address}</div>
                  </td>
                  <td style="text-align:right">
                    <a class="btn sm" href={`/objekte/${s.id}/vertrag?art=${art}`}>
                      {label} erstellen
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div class="flash warn">Der Kunde hat kein aktives Objekt – bitte zuerst ein Objekt anlegen.</div>
        )}
      </div>
    ));
  });

  app.get(`/kunden/:id{${UUID}}/dokumente`, (c) =>
    customerPage(c, 'dokumente', async (cust) => (
      <>
        {await (async () => {
          // Unterteilung wie am Objekt (Ahmed 08.10.); alte Ablage „Kundendokument“ steht unter „Weitere Dateien“
          const files = await listFiles(sql, { type: 'customer', id: cust.id });
          const allowed = c.get('sites');
          const attSites = (
            await sql<
              { id: string; site_no: string; name: string; gbu_am: string | null; gbu_durch: string | null }[]
            >`
              select id, site_no, name, folder_info ->> 'gbu_am' as gbu_am, folder_info ->> 'gbu_durch' as gbu_durch
                from app.sites where customer_id = ${cust.id} and active order by site_no`
          ).filter((x) => allowed === null || allowed.includes(x.id));
          const gbuDone = attSites.filter((x) => x.gbu_am).length;
          const known = new Set(CUSTOMER_DOC_CATEGORIES.map((k) => k.name));
          const other = files.filter((f) => !f.category || !known.has(f.category));
          return (
            <>
              <div class="actions" style="margin-top:0">
                <span class="mut small">{files.length} Dateien</span>
                {files.length > 0 && (
                  <a class="btn sm sec" href={zipHref('customer', cust.id, `Dokumente_${cust.customer_no}`)}>
                    Alle als ZIP herunterladen
                  </a>
                )}
                {/* alle Erstellen-Funktionen in einem Menü (Ahmed 08.11.), darunter nur die Ablage-Ordner */}
                <details class="dd">
                  <summary class="btn sm">
                    Dokument erstellen <Icon name="chevron" size={14} />
                  </summary>
                  <div class="drop">
                    <a href={`/brief?an=kunde&id=${cust.id}`}>Freien Brief schreiben</a>
                    <a href={`/kunden/${cust.id}/vertrag?art=reinigung`}>Reinigungsvertrag</a>
                    <a href={`/kunden/${cust.id}/vertrag?art=aue`}>Arbeitnehmerüberlassungsvertrag</a>
                    <a href="#dok-uebersicht">Objekt- und Personalübersicht (PDF)</a>
                    <a href="#dok-anwesenheit">Anwesenheitsliste</a>
                    <a href={`/zyklisch?kunde=${cust.id}`}>Zyklische Arbeiten (Liste zum Abzeichnen)</a>
                    {allowed === null && (
                      <a href={`/kunden/${cust.id}/personaleinsatzliste`}>
                        Personaleinsatzliste + Mindestlohnbestätigung
                      </a>
                    )}
                    {allowed === null && attSites.length > 0 && (
                      <a href="#dok-gbu">Wirksamkeitskontrolle eintragen</a>
                    )}
                  </div>
                </details>
                {files.length > 0 && (
                  <a class="btn sm sec" href={`/kunden/${cust.id}/dokumente/uebertragen`}>
                    Auf Objekte übertragen
                  </a>
                )}
                <DocFoldAll />
              </div>
              <details class="card tool-box" id="dok-uebersicht">
                <summary>
                  <b>Objekt- und Personalübersicht für den Kunden (PDF)</b>{' '}
                  <span class="mut small">
                    (eingesetzte Mitarbeitende, Ansprechpartner, Schlüssel, Vertretung, Nachweise, Notfall)
                  </span>
                </summary>
                <form method="get" action={`/kunden/${cust.id}/uebersicht.pdf`} target="_blank">
                  <label>
                    Objekt
                    <select name="objekt">
                      <option value="alle">alle aktiven Objekte ({attSites.length})</option>
                      {attSites.map((s) => (
                        <option value={s.id}>
                          {s.site_no} · {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style="display:grid;gap:4px;margin:10px 0">
                    {DOSSIER_PARTS.map((x) => (
                      <label style="display:flex;gap:8px;align-items:center;font-weight:400">
                        <input type="checkbox" name="teil" value={x.key} checked={x.key !== 'gbu'} />
                        {x.label}
                      </label>
                    ))}
                  </div>
                  <p class="small mut" style="margin:4px 0 10px">
                    Nur Angaben, die in der App hinterlegt sind; Fehlendes steht als „nicht hinterlegt“. An
                    den Kunden gehen nur Name, Funktion und Einsatz der Mitarbeitenden – Führungszeugnisse nur
                    als „liegt vor“.
                  </p>
                  <button class="btn sec" type="submit">
                    <Icon name="download" /> Übersicht als PDF
                  </button>
                </form>
              </details>
              {allowed === null && attSites.length > 0 && (
                <details class="card tool-box" id="dok-gbu">
                  <summary>
                    <b>Gefährdungsbeurteilung: Wirksamkeitskontrolle eintragen</b>{' '}
                    <span class="mut small">
                      ({gbuDone} von {attSites.length} Objekten eingetragen)
                    </span>
                  </summary>
                  <form method="post" action={`/kunden/${cust.id}/gbu-kontrolle`}>
                    <label>
                      Objekt
                      <select name="objekt">
                        <option value="alle">alle aktiven Objekte ({attSites.length})</option>
                        {attSites.map((s) => (
                          <option value={s.id}>
                            {s.site_no} · {s.name}
                            {s.gbu_am ? ` – zuletzt ${formatDateDe(s.gbu_am)}` : ' – noch keine'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Kontrolle durchgeführt am
                      <input type="date" name="am" value={todayBerlin()} max={todayBerlin()} required />
                    </label>
                    <label>
                      durchgeführt von
                      <input
                        name="durch"
                        maxlength={200}
                        placeholder="leer = jeweilige Objektleitung des Objekts"
                      />
                    </label>
                    <p class="small mut" style="margin:4px 0 10px">
                      Steht danach in der Gefährdungsbeurteilung jedes gewählten Objekts als „Kontrolle am …
                      durch …, Maßnahmen umgesetzt und wirksam“ (ohne Unterschrift). Nur eintragen, wenn die
                      Begehung tatsächlich stattgefunden hat.
                    </p>
                    <button
                      class="btn sec"
                      type="submit"
                      data-noback
                      data-confirm="Wirksamkeitskontrolle für die gewählten Objekte eintragen?"
                    >
                      Für die gewählten Objekte speichern
                    </button>
                  </form>
                </details>
              )}
              <details class="card tool-box" id="dok-anwesenheit">
                <summary>
                  <b>Anwesenheitsliste drucken</b>{' '}
                  <span class="mut small">
                    (zwei Monate je Seite – nur Kunde, ein Objekt oder alle in einer PDF)
                  </span>
                </summary>
                <AttendanceForm action={`/kunden/${cust.id}/anwesenheit.pdf`} sites={attSites} />
              </details>
              {CUSTOMER_DOC_CATEGORIES.map((k) => {
                const list = files.filter((f) => f.category === k.name);
                return (
                  <details class="doc-cat card" open={docOpen(list.length)}>
                    <summary>
                      <b>{k.name}</b> <span class="mut small">({list.length})</span>
                    </summary>
                    <p class="small mut" style="margin:6px 0">
                      {k.hint}
                    </p>
                    <FileArea
                      link={{ type: 'customer', id: cust.id }}
                      files={list}
                      category={k.name}
                      title={`${k.name} hochladen`}
                      maxBytes={deps.env.UPLOAD_MAX_BYTES}
                    />
                  </details>
                );
              })}
              {other.length > 0 && (
                <details class="doc-cat card" open={docOpen(other.length)}>
                  <summary>
                    <b>Weitere Dateien</b> <span class="mut small">({other.length})</span>
                  </summary>
                  <FileArea
                    link={{ type: 'customer', id: cust.id }}
                    files={other}
                    maxBytes={deps.env.UPLOAD_MAX_BYTES}
                    listOnly
                  />
                </details>
              )}
            </>
          );
        })()}
        <WordTemplateBox
          templates={await listWordTemplates(sql, 'kunde')}
          target={{ type: 'customer', id: cust.id }}
        />
      </>
    )),
  );

  // Anwesenheitsliste für ein oder alle aktiven Objekte des Kunden (Ahmed 29.10.)
  app.get(`/kunden/:id{${UUID}}/anwesenheit.pdf`, async (c) => {
    const id = c.req.param('id');
    const allowed = c.get('sites');
    const sites = (
      await sql<{ id: string; site_no: string }[]>`
        select id, site_no from app.sites where customer_id = ${id} and active order by site_no`
    ).filter((x) => allowed === null || allowed.includes(x.id));
    const want = c.req.query('objekt') ?? 'alle';
    const { month, pages } = attendanceQuery((k) => c.req.query(k));
    if (want === 'kunde') {
      if (allowed !== null) throw new BusinessError('Nur das Büro');
      const pdf = await attendancePdfForCustomer(sql, id, month, pages);
      const [cu0] = await sql<
        { customer_no: string | null }[]
      >`select customer_no from app.customers where id = ${id}`;
      return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Anwesenheitsliste_${cu0?.customer_no ?? 'Kunde'}_${month}.pdf"`,
        'Cache-Control': 'private, no-store',
      });
    }
    const pick = want === 'alle' ? sites : sites.filter((x) => x.id === want);
    if (!pick.length) throw new BusinessError('Kein aktives Objekt gewählt');
    const pdf = await attendancePdfForSites(
      sql,
      pick.map((x) => x.id),
      month,
      pages,
    );
    const [cu] = await sql<
      { customer_no: string | null }[]
    >`select customer_no from app.customers where id = ${id}`;
    const name = pick.length === 1 ? pick[0]!.site_no : (cu?.customer_no ?? 'Kunde');
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Anwesenheitsliste_${name}_${month}.pdf"`,
      'Cache-Control': 'private, no-store',
    });
  });

  // Wirksamkeitskontrolle der GBU für alle bzw. ein Objekt des Kunden (Ahmed 05.11.2026) – nur Büro
  app.post(`/kunden/:id{${UUID}}/gbu-kontrolle`, async (c) => {
    const id = c.req.param('id');
    const target = `/kunden/${id}/dokumente`;
    if (c.get('sites') !== null) return back(c, target, { fehler: 'Nur das Büro' });
    const b = await c.req.parseBody();
    const want = typeof b.objekt === 'string' ? b.objekt : 'alle';
    try {
      const n = await saveRiskCheckForCustomer(
        sql,
        id,
        want === 'alle' ? null : [want],
        typeof b.am === 'string' ? b.am : '',
        typeof b.durch === 'string' ? b.durch : '',
        c.get('actor'),
      );
      return back(c, target, {
        ok: `Wirksamkeitskontrolle für ${n} Objekt${n === 1 ? '' : 'e'} gespeichert.`,
      });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, target, { fehler: e.message });
      throw e;
    }
  });

  // Objekt- und Personalübersicht für den Kunden (Ahmed 05.11.2026) – nur Büro
  app.get(`/kunden/:id{${UUID}}/uebersicht.pdf`, async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro');
    const want = c.req.query('objekt') ?? 'alle';
    const teile = c.req.queries('teil') ?? [];
    const parts = DOSSIER_PARTS.map((x) => x.key).filter((k) => teile.includes(k));
    const { pdf, name } = await buildCustomerDossierPdf(deps, c.req.param('id'), {
      siteIds: want === 'alle' ? undefined : [want],
      parts: c.req.query('teil') === undefined ? undefined : parts.length ? parts : ['kontakte'],
    });
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${name}"`,
      'Cache-Control': 'private, no-store',
    });
  });

  // Kunden-Dokumente (z. B. LV) auf mehrere oder alle Objekte übertragen (Ahmed 17.10.) – nur Verknüpfung, keine Kopie
  const SITE_CAT_OF: Record<string, string> = {
    Leistungsverzeichnis: 'Leistungsverzeichnis',
    Vertrag: 'Vertrag',
  };
  app.get(`/kunden/:id{${UUID}}/dokumente/uebertragen`, (c) =>
    customerPage(c, 'dokumente', async (cust) => {
      if (c.get('sites') !== null) throw new BusinessError('Nur das Büro kann Dokumente übertragen');
      const files = await listFiles(sql, { type: 'customer', id: cust.id });
      const pre = c.req.query('datei');
      const sites = await sql<
        { id: string; site_no: string; name: string; street: string | null; active: boolean }[]
      >`
        select id, site_no, name, street, active from app.sites where customer_id = ${cust.id}
         order by not active, site_no`;
      const active = sites.filter((s) => s.active);
      return (
        <form method="post" action={`/kunden/${cust.id}/dokumente/uebertragen`} class="card">
          <h3 style="margin-top:0">Dokumente auf Objekte übertragen</h3>
          <p class="small mut">
            Die Datei wird nicht kopiert, sondern zusätzlich beim Objekt abgelegt (unter Objekt → Dokumente).
            Schon vorhandene bleiben unverändert.
          </p>
          {files.length === 0 ? (
            <p class="mut">Beim Kunden liegen noch keine Dokumente.</p>
          ) : (
            <>
              <h4>1. Dokumente</h4>
              <div class="stack">
                {files.map((f) => (
                  <label class="chk">
                    <input type="checkbox" name="file" value={f.id} checked={pre === f.id} />{' '}
                    {f.original_name} <span class="mut small">· {f.category ?? 'ohne Kategorie'}</span>
                  </label>
                ))}
              </div>
              <h4>2. Objekte</h4>
              <label class="chk">
                <input
                  type="checkbox"
                  onclick="document.querySelectorAll('input[name=site][data-active]').forEach(function(x){x.checked=this.checked}.bind(this))"
                />{' '}
                <b>alle aktiven Objekte ({active.length})</b>
              </label>
              <div class="stack" style="margin-top:6px">
                {sites.map((s) => (
                  <label class="chk">
                    <input
                      type="checkbox"
                      name="site"
                      value={s.id}
                      data-active={s.active ? '1' : undefined}
                    />{' '}
                    {s.site_no} {s.name}
                    <span class="mut small">
                      {s.street ? ` · ${s.street}` : ''}
                      {s.active ? '' : ' · inaktiv'}
                    </span>
                  </label>
                ))}
              </div>
              <h4>3. Ablegen unter</h4>
              <select name="category" data-nosearch>
                <option value="">
                  wie beim Kunden (LV → Leistungsverzeichnis, Vertrag → Vertrag, sonst Sonstiges)
                </option>
                {SITE_DOC_CATEGORIES.map((k) => (
                  <option value={k.name}>{k.name}</option>
                ))}
              </select>
              <div class="formfoot">
                <button class="btn">Übertragen</button>
                <a class="btn sec" href={`/kunden/${cust.id}/dokumente`}>
                  Abbrechen
                </a>
              </div>
            </>
          )}
        </form>
      );
    }),
  );
  app.post(`/kunden/:id{${UUID}}/dokumente/uebertragen`, async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro kann Dokumente übertragen');
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const cat = str(b, 'category');
    const fileIds = arr(b, 'file');
    // ohne Auswahl der Ablage: je Datei passend zur Kategorie beim Kunden
    const files = await listFiles(sql, { type: 'customer', id });
    let added = 0;
    const groups = new Map<string, string[]>();
    for (const fid of fileIds) {
      const f = files.find((x) => x.id === fid);
      const target = cat || SITE_CAT_OF[f?.category ?? ''] || 'Sonstiges';
      groups.set(target, [...(groups.get(target) ?? []), fid]);
    }
    if (!groups.size) throw new BusinessError('Bitte mindestens ein Dokument auswählen');
    for (const [category, ids] of groups)
      added += await linkCustomerFilesToSites(
        sql,
        { customerId: id, fileIds: ids, siteIds: arr(b, 'site'), category },
        c.get('actor'),
      );
    return back(c, `/kunden/${id}/dokumente`, {
      ok: added
        ? `${added} Ablage(n) bei Objekten angelegt.`
        : 'War schon bei allen gewählten Objekten abgelegt.',
    });
  });

  // ------------------------------------------------------------------ Objekte

  const siteFilter = parseSiteFilter;

  app.get('/objekte', async (c) => {
    const filter = { ...siteFilter((k) => c.req.query(k)), branch: c.get('branch') ?? null };
    const { rows, counts, total } = await filteredSites(sql, c.get('sites'), filter);
    const pages = Math.max(1, Math.ceil(rows.length / SITE_PAGE_SIZE));
    const pageNo = Math.min(pages, Math.max(1, Number(c.req.query('seite') ?? 1) || 1));
    return page(
      c,
      'Objekte',
      'kunden',
      <SiteList
        rows={rows.slice((pageNo - 1) * SITE_PAGE_SIZE, pageNo * SITE_PAGE_SIZE)}
        filtered={rows.length}
        counts={counts}
        total={total}
        filter={filter}
        page={pageNo}
        managers={await managers(sql)}
        showManagerFilter={c.get('sites') === null}
      />,
    );
  });

  // mehrere Objekte auf einmal aktiv/inaktiv setzen (Ahmed 09.10.)
  app.post('/objekte/status', async (c) => {
    if (c.get('sites') !== null) throw new BusinessError('Nur das Büro kann Objekte aktiv/inaktiv setzen');
    const b = await c.req.parseBody({ all: true });
    const ids = ([] as unknown[])
      .concat(b.ids ?? [])
      .map(String)
      .filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const active = b.aktion === 'aktiv';
    const z =
      typeof b.zurueck === 'string' && b.zurueck.startsWith('/') && !b.zurueck.startsWith('//')
        ? b.zurueck
        : '/objekte';
    if (!ids.length) return back(c, z, { fehler: 'Keine Objekte markiert' });
    const r = await sql`update app.sites set active = ${active}, version = version + 1
                         where id = any(${ids}::uuid[]) and active <> ${active}`;
    await sql`insert into app.audit_log (actor, action, entity, details)
              values (${c.get('actor')}, ${active ? 'activate' : 'deactivate'}, 'site', ${sql.json({ ids })})`;
    return back(c, z, {
      ok: `${anz(r.count, 'Objekt', 'Objekte')} ${active ? 'aktiv' : 'inaktiv'} gesetzt.`,
    });
  });

  app.get('/objekte/export.csv', async (c) => {
    const { rows } = await filteredSites(sql, c.get('sites'), {
      ...siteFilter((k) => c.req.query(k)),
      branch: c.get('branch') ?? null,
    });
    return new Response(sitesCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="Objekte_${todayBerlin()}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.get('/objekte/neu', (c) => {
    const kunde = c.req.query('kunde');
    return c.redirect(
      `/objekte/${randomUUID()}/bearbeiten${kunde ? `?kunde=${encodeURIComponent(kunde)}` : ''}`,
    );
  });

  const sitePage = async (
    c: Context<AppEnv>,
    active: string,
    body: (s: NonNullable<Awaited<ReturnType<typeof getSite>>>) => Promise<Child> | Child,
  ) => {
    const id = c.req.param('id')!;
    assertSite(c, id);
    const s = await getSite(sql, id);
    if (!s) return c.redirect(`/objekte/${id}/bearbeiten`);
    const [counts] = await sql<
      { services: number; notes: number; invoices: number; employees: number; tasks: number }[]
    >`
      select (select count(*)::int from app.site_services where site_id = ${id} and active) as services,
             (select count(*)::int from app.notes where entity_type = 'site' and entity_id = ${id}) as notes,
             (select count(*)::int from app.invoices where site_id = ${id} and status = 'issued')
               + (select count(distinct x.invoice_id)::int from app.legacy_invoice_lines x where x.site_id = ${id}) as invoices,
             (select count(*)::int from app.employee_sites where site_id = ${id}) as employees,
             (select count(*)::int from app.tasks t where t.entity_type = 'site' and t.entity_id = ${id} and t.status = 'open'
                and ${taskViewerOf(c) ? taskVisibleTo(sql, taskViewerOf(c)!) : sql`true`}) as tasks`;
    const [[manager], [cl], customer] = await Promise.all([
      sql<{ name: string; phone: string | null; email: string | null }[]>`
        select p.name, p.phone, p.email from app.sites s join app.manager_contacts p on p.user_id = s.manager_user_id
         where s.id = ${id}`,
      // Reinigungskräfte: aktive Mitarbeitende am Objekt ohne Kennzeichen „Objektleitung“
      sql<{ n: number }[]>`
        select count(*)::int as n from app.employee_sites es join app.employees e on e.id = es.employee_id
         where es.site_id = ${id} and e.status = 'aktiv' and not ('Objektleitung' = any(e.tags))`,
      getCustomer(sql, s.customer_id),
    ]);
    const content = await body(s);
    return page(
      c,
      s.name,
      'kunden',
      <SiteShell
        s={s}
        counts={counts!}
        active={active}
        role={c.get('user').role}
        nui={false}
        info={{ manager: manager ?? null, cleaners: cl!.n, customer: customer! }}
      >
        {content}
      </SiteShell>,
    );
  };

  shells.site = sitePage as unknown as NonNullable<Ctx['shells']['site']>;

  app.get(`/objekte/:id{${UUID}}`, (c) =>
    sitePage(c, 'uebersicht', async (s) => {
      const [services, employees, tasks] = await Promise.all([
        listServices(sql, s.id),
        sql<{ id: string; name: string; phone: string | null }[]>`
          select e.id, e.last_name || ', ' || e.first_name as name, coalesce(e.mobile, e.phone) as phone
            from app.employee_sites es join app.employees e on e.id = es.employee_id
           where es.site_id = ${s.id} and e.status = 'aktiv' and not ('Objektleitung' = any(e.tags)) order by 2`,
        listTasks(sql, { status: 'open', entity: { type: 'site', id: s.id }, onlyFor: taskViewerOf(c) }),
      ]);
      const contacts = (await listContacts(sql, s.customer_id)).map((k) => ({
        name: [k.first_name, k.last_name].filter(Boolean).join(' '),
        position: k.position,
        phone: k.mobile || k.phone,
        email: k.email,
      }));
      const [school] = await sql<
        { on: boolean; special: string | null }[]
      >`select school_closure as on, folder_info ->> 'besonderheiten' as special from app.sites where id = ${s.id}`;
      const [cl] = await sql<{ n: number; next: string | null }[]>`
        select count(*)::int as n, min(date_from)::text as next from app.site_closures
         where site_id = ${s.id} and date_to >= current_date`;
      return (
        <SiteOverview
          s={s}
          services={services}
          employees={employees}
          ol={c.get('user').role === 'objektleitung'}
          contacts={contacts}
          special={school?.special ?? null}
          tasksSlot={<TaskBox tasks={tasks} doneLink={`/objekte/${s.id}/aufgaben?status=done`} />}
          docsSlot={
            <>
              <div class="quiet-box" style="margin-bottom:8px">
                <a href={`/objekte/${s.id}/schliesszeiten`}>Schließzeiten</a>{' '}
                <span class="small mut">
                  {cl?.n
                    ? `${cl.n} kommend, nächste ab ${cl.next!.split('-').reverse().join('.')}`
                    : 'keine eingetragen'}
                </span>
              </div>
              <SchoolCard
                siteId={s.id}
                on={!!school?.on}
                canEdit={['admin', 'personal'].includes(c.get('user').role)}
              />
            </>
          }
        />
      );
    }),
  );

  app.get(`/objekte/:id{${UUID}}/rechnungsangaben`, (c) =>
    sitePage(c, 'rechnungsangaben', async (s) => {
      const [[site], groups, customer] = await Promise.all([
        sql<
          (Site & SiteBilling & { invoice_group_id: string | null })[]
        >`select * from app.sites where id = ${s.id}`,
        listInvoiceGroups(sql, s.customer_id),
        getCustomer(sql, s.customer_id),
      ]);
      const eff = await effectiveBilling(sql, s.customer_id, s.id);
      const groupsUrl = `/kunden/${s.customer_id}/rechnungsgruppen`;
      return (
        <div style="max-width:820px">
          <form method="post" action={`/objekte/${s.id}/rechnungsangaben`} class="card">
            <h3>Rechnungsgruppe dieses Objekts</h3>
            <p class="mut small" style="margin-top:-4px">
              Die Rechnungseinstellungen (Adresse, E-Mails, Format, Leitweg-ID, Zahlungsziel, Skonto) kommen
              aus der gewählten Rechnungsgruppe von {customer!.name}.
            </p>
            <div class="list">
              {groups
                .filter((g) => g.active || g.id === site!.invoice_group_id)
                .map((g) => (
                  <label class="row" for={`grp-${g.id}`} style="cursor:pointer;margin:0">
                    <input
                      type="radio"
                      id={`grp-${g.id}`}
                      name="invoice_group_id"
                      value={g.id}
                      checked={g.id === site!.invoice_group_id}
                    />
                    <div class="main">
                      <b style="color:var(--ink)">{g.name}</b>
                      {g.combine && (
                        <span class="badge info" style="margin-left:8px">
                          Sammelrechnung
                        </span>
                      )}
                      <div class="small mut">
                        {FORMAT_LABEL[g.bill_format]}
                        {g.buyer_reference ? ` · Leitweg-ID ${g.buyer_reference}` : ''}
                        {g.bill_emails.length
                          ? ` · ${g.bill_emails.join(', ')}`
                          : ' · keine Rechnungs-E-Mail'}
                      </div>
                    </div>
                    <div class="side">
                      <a class="small" href={`${groupsUrl}?bearbeiten=${g.id}`}>
                        bearbeiten
                      </a>
                    </div>
                  </label>
                ))}
            </div>
            <div class="formfoot">
              <a class="btn sec" href={`${groupsUrl}?neu=1`}>
                + Neue Rechnungsgruppe
              </a>
              <button class="btn">Speichern</button>
            </div>
          </form>
          <div class="card">
            <h3>So geht die Rechnung raus</h3>
            {site!.billing_mode === 'eigen' && (
              <p class="small" style="color:var(--warn)">
                Dieses Objekt hat noch eigene (alte) Rechnungsangaben, die vor der Gruppe gelten.
              </p>
            )}
            <dl class="kv">
              <dt>Rechnung an</dt>
              <dd>
                {eff.name}
                {eff.name2 && <div>{eff.name2}</div>}
                <div>{eff.street}</div>
                <div>
                  {eff.postalCode} {eff.city}
                </div>
              </dd>
              <dt>E-Mail</dt>
              <dd>
                {eff.emails.join(', ') || (
                  <span style="color:var(--warn)">keine – Versand nicht möglich</span>
                )}
              </dd>
              <dt>Format</dt>
              <dd>{FORMAT_LABEL[eff.format]}</dd>
              {eff.leitwegId && (
                <>
                  <dt>Leitweg-ID</dt>
                  <dd>{eff.leitwegId}</dd>
                </>
              )}
              <dt>Zahlungsziel</dt>
              <dd>
                {eff.paymentTermsDays} Tage
                {eff.skonto &&
                  ` · ${String(eff.skonto.percentBp / 100).replace('.', ',')} % Skonto bei Zahlung in ${eff.skonto.days} Tagen`}
              </dd>
            </dl>
          </div>
        </div>
      );
    }),
  );

  app.post(`/objekte/:id{${UUID}}/rechnungsangaben`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody({ all: true });
    const gid = str(body, 'invoice_group_id') ?? '';
    try {
      if (!/^[0-9a-f-]{36}$/.test(gid)) throw new BusinessError('Bitte eine Rechnungsgruppe wählen');
      await setSiteInvoiceGroup(sql, id, gid, c.get('actor'));
    } catch (e) {
      if (e instanceof BusinessError)
        return back(c, `/objekte/${id}/rechnungsangaben`, { fehler: e.message });
      throw e;
    }
    return back(c, `/objekte/${id}/rechnungsangaben`, { ok: 'Rechnungsgruppe gespeichert.' });
  });

  /** Neues Objekt beim Kunden: Nummer vorschlagen, Adresse vom Kunden vorbelegen (änderbar). */
  const newSiteDefaults = async (kunde: string): Promise<Partial<Site>> => {
    if (!kunde) return { customer_id: '', site_no: '' };
    const cust = await getCustomer(sql, kunde).catch(() => null);
    return {
      customer_id: kunde,
      site_no: (await suggestSiteNo(sql, kunde)) || '',
      street: cust?.street ?? null,
      postal_code: cust?.postal_code ?? null,
      city: cust?.city ?? null,
    };
  };

  app.get(`/objekte/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const s = await getSite(sql, id);
    const customers = await listCustomers(sql);
    const kunde = c.req.query('kunde') ?? '';
    const siblings = s ? await listSites(sql, s.customer_id) : [];
    const form = (
      <SiteForm
        id={id}
        s={s ?? (await newSiteDefaults(kunde))}
        customers={customers}
        isNew={!s}
        managers={await managers(sql)}
        branchField={
          <BranchField
            branches={await branchesFor(c)}
            value={s?.branch_id ?? null}
            selected={c.get('branch')}
            isNew={!s}
            site
          />
        }
      />
    );
    if (!s) {
      return page(
        c,
        'Neues Objekt',
        'kunden',
        <>
          <PageHead title="Neues Objekt" />
          {kunde && (
            <p class="small mut" style="margin:0 0 8px">
              Adresse ist vom Kunden übernommen – ändern, wenn das Objekt woanders liegt.
            </p>
          )}
          <div class="card">{form}</div>
        </>,
      );
    }
    // Bearbeiten ohne die Objekt-Reiter
    return page(
      c,
      `${s.name} bearbeiten`,
      'kunden',
      <>
        <PageHead
          title={`${s.name} bearbeiten`}
          crumbs={[
            ['Objekte', '/objekte'],
            [s.name, `/objekte/${s.id}`],
          ]}
        />
        <div class="card">{form}</div>
        {c.get('user').role === 'admin' && (
          <details class="card">
            <summary>
              <b>Objekt doppelt? Mit einem anderen Objekt zusammenführen</b>
            </summary>
            <p class="small mut">
              Alles von{' '}
              <b>
                {s.site_no} {s.name}
              </b>{' '}
              – Leistungen, Einsätze, erfasste Zeiten, Rechnungen, Raumbuch, Schlüssel, Dokumente, Notizen,
              Aufgaben – wird auf das gewählte Objekt umgehängt, danach wird dieses Objekt gelöscht. Was sich
              nicht umhängen lässt (z. B. ausgestellte Rechnungen sind unveränderbar), bleibt hier; das Objekt
              wird dann nur deaktiviert. Zeiten bekommen einen Eintrag im Änderungsprotokoll. Nicht rückgängig
              zu machen.
            </p>
            {(() => {
              const others = siblings.filter((x) => x.id !== s.id);
              return others.length === 0 ? (
                <div class="empty">Der Kunde hat keine weiteren Objekte.</div>
              ) : (
                <form
                  method="post"
                  action={`/objekte/${s.id}/zusammenfuehren`}
                  class="actions"
                  onsubmit={`return confirm(${JSON.stringify(`${s.site_no} ${s.name} in das gewählte Objekt zusammenführen und danach löschen? Das lässt sich nicht rückgängig machen.`)})`}
                >
                  <select name="ziel" required style="max-width:520px">
                    <option value="">– behalten wird: Objekt wählen –</option>
                    {others.map((x) => (
                      <option value={x.id}>
                        {x.site_no} · {x.name}
                        {x.street ? ` · ${x.street}` : ''}
                        {x.active ? '' : ' (inaktiv)'}
                      </option>
                    ))}
                  </select>
                  <button class="btn danger">Zusammenführen</button>
                </form>
              );
            })()}
          </details>
        )}
      </>,
    );
  });

  app.post(`/objekte/:id{${UUID}}/zusammenfuehren`, async (c) => {
    if (c.get('user').role !== 'admin') throw new BusinessError('Nur für Administratoren');
    const id = c.req.param('id');
    const ziel = str(await c.req.parseBody(), 'ziel') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(ziel))
      return back(c, `/objekte/${id}/bearbeiten`, { fehler: 'Bitte Objekt wählen' });
    const r = await mergeSites(sql, id, ziel, c.get('actor'));
    const moved = Object.values(r.moved).reduce((a, b) => a + b, 0);
    const left = Object.values(r.left).reduce((a, b) => a + b, 0);
    return back(c, `/objekte/${ziel}`, {
      ok: `Zusammengeführt: ${moved} Einträge umgehängt${
        r.deleted
          ? ', doppeltes Objekt gelöscht.'
          : `; ${left} Einträge (z. B. ausgestellte Rechnungen) bleiben am alten Objekt, es ist jetzt deaktiviert.`
      }`,
    });
  });

  app.post(`/objekte/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    // Objekt-Stammdaten nur Büro (Admin, Buchhaltung) – Objektleitung/Personal dürfen die Übersicht sehen, nicht speichern
    if (!['admin', 'buchhaltung'].includes(c.get('user').role))
      throw new HTTPException(403, { message: 'Objekt-Stammdaten darf nur das Büro ändern' });
    const body = await c.req.parseBody();
    const parsed = siteInput.safeParse(body);
    if (!parsed.success) throw new BusinessError(parsed.error.issues.map((i) => i.message).join('\n'));
    const wasNew = !(await getSite(sql, id));
    try {
      await saveSite(sql, id, parsed.data, c.get('actor'), versionOf(body.version));
      await applyBranch(
        sql,
        'sites',
        id,
        typeof body.branch_id === 'string' ? body.branch_id : undefined,
        c.get('branch') ?? null,
        wasNew,
      );
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        throw new BusinessError('Objektnummer ist bereits vergeben');
      throw err;
    }
    return back(c, `/objekte/${id}`, { ok: 'Objekt gespeichert.' });
  });

  app.get(`/objekte/:id{${UUID}}/leistungen`, (c) =>
    sitePage(c, 'leistungen', async (s) => {
      const today = todayBerlin();
      const qm = c.req.query('monat');
      const month = qm && /^\d{4}-\d{2}$/.test(qm) ? qm : today.slice(0, 7);
      const qd = c.req.query('datum');
      const monthEnd = monthBounds(month).end;
      const invoiceDate = qd && /^\d{4}-\d{2}-\d{2}$/.test(qd) ? qd : monthEnd <= today ? monthEnd : '';
      const [services, preview, [grp]] = await Promise.all([
        listServices(sql, s.id),
        billingPreview(sql, s.id, month),
        sql<
          { name: string }[]
        >`select g.name from app.sites x join app.invoice_groups g on g.id = x.invoice_group_id
                                where x.id = ${s.id} and g.active`,
      ]);
      const [siteCount] = await sql<{ n: number }[]>`
        select count(*)::int as n from app.sites where customer_id = ${s.customer_id} and active`;
      const [execServices, openExec] = await Promise.all([
        executableServices(sql, s.id),
        listOpenExecutions(sql, { siteId: s.id }),
      ]);
      // Stand je Leistung (neue Oberfläche, Ahmed 13.11.)
      const progress = new Map<string, SvcStep[]>();
      const add = (id: string, x: SvcStep) => progress.set(id, [...(progress.get(id) ?? []), x]);
      const cur = today.slice(0, 7);
      if (month === cur)
        for (const p of preview)
          add(
            (p.service as { id: string }).id,
            p.billedInvoice
              ? {
                  t: `${monthLabelDe(cur)} abgerechnet${p.billedNumber ? ` (${p.billedNumber})` : ' (Entwurf)'}`,
                  tone: 'ok',
                }
              : { t: `${monthLabelDe(cur)} noch nicht abgerechnet`, tone: 'now' },
          );
      for (const x of execServices) {
        if (x.open_count) add(x.id, { t: `${x.open_count} ausgeführt, noch nicht abgerechnet`, tone: 'now' });
        if (x.next_due)
          add(
            x.id,
            x.next_due <= today
              ? { t: `fällig seit ${dateDe(x.next_due)}`, tone: 'err' }
              : { t: `nächste Ausführung ${dateDe(x.next_due)}`, tone: 'open' },
          );
        else if (x.billing_cycle === 'einmalig' && x.done_at)
          add(x.id, { t: `ausgeführt ${dateDe(x.done_at)}`, tone: 'ok' });
      }
      for (const sv of services)
        if (sv.active && sv.last_billed_month && !progress.get(sv.id)?.some((x) => x.tone === 'ok'))
          add(sv.id, { t: `zuletzt abgerechnet ${monthLabelDe(sv.last_billed_month)}`, tone: 'ok' });
      return (
        <>
          <ServicesPanel
            progress={c.get('uiNew') ? progress : undefined}
            siteId={s.id}
            services={services}
            newServiceId={randomUUID()}
            siteGroup={grp?.name ?? null}
            regie={{
              token: randomUUID(),
              customerName: s.customer_name ?? 'dem Kunden',
              siteCount: siteCount?.n ?? 1,
              today,
            }}
            month={month}
            invoiceDate={invoiceDate}
            preview={preview}
          />
          <ExecutePanel
            siteId={s.id}
            services={execServices}
            open={openExec}
            token={randomUUID()}
            today={todayBerlin()}
          />
          <DeductionPanel
            siteId={s.id}
            services={services}
            deductions={await listDeductions(sql, s.id)}
            token={randomUUID()}
            month={month}
          />
        </>
      );
    }),
  );

  // Monatsabzüge an regelmäßigen Leistungen (Ahmed 09.12.)
  app.post(`/objekte/:id{${UUID}}/abzuege`, async (c) => {
    const id = c.req.param('id');
    if (!['admin', 'buchhaltung'].includes(c.get('user').role))
      throw new HTTPException(403, { message: 'Abzüge darf nur das Büro eintragen' });
    const b = await c.req.parseBody({ all: true });
    const ziel = `/objekte/${id}/leistungen#abzuege`;
    try {
      const amt = str(b, 'amount') ?? '';
      let cents: bigint;
      try {
        cents = parseEuro(amt);
      } catch {
        throw new BusinessError(`Betrag „${amt}“ ist keine gültige Zahl`);
      }
      const r = await addDeduction(
        sql,
        {
          id: str(b, 'id') ?? randomUUID(),
          siteId: id,
          serviceId: str(b, 'service') ?? '',
          month: str(b, 'month') ?? '',
          amountCents: cents,
          reason: str(b, 'reason') ?? '',
          mode: str(b, 'mode') === 'korrektur' ? 'korrektur' : 'naechste',
        },
        c.get('actor'),
      );
      const ok =
        r.state === 'entwurf'
          ? 'Abzug gespeichert und in den Rechnungsentwurf des Monats übernommen.'
          : r.state === 'korrektur'
            ? 'Abzug gespeichert – Rechnungskorrektur als Entwurf erstellt (prüfen und fertigstellen).'
            : r.state === 'naechste'
              ? 'Abzug gespeichert. Der Monat ist schon ausgestellt – der Abzug kommt auf die nächste Rechnung dieser Leistung.'
              : 'Abzug gespeichert – kommt automatisch auf die Rechnung des Monats.';
      return back(c, ziel, { ok });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, ziel, { fehler: e.message });
      throw e;
    }
  });
  app.post(`/objekte/:id{${UUID}}/abzuege/:did{${UUID}}/loeschen`, async (c) => {
    const id = c.req.param('id');
    if (!['admin', 'buchhaltung'].includes(c.get('user').role))
      throw new HTTPException(403, { message: 'Abzüge darf nur das Büro eintragen' });
    const ziel = `/objekte/${id}/leistungen#abzuege`;
    try {
      await deleteDeduction(sql, c.req.param('did'), id, c.get('actor'));
      return back(c, ziel, { ok: 'Abzug gelöscht.' });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, ziel, { fehler: e.message });
      throw e;
    }
  });

  // Leistungen „je Ausführung“ / „einmalig“ verrichten → vorgemerkt
  app.post(`/objekte/:id{${UUID}}/verrichten`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const ids = arr(b, 'service');
    const items = ids.map((sid) => {
      const q = str(b, `qty_${sid}`);
      let quantity: bigint | null = null;
      if (q) {
        try {
          quantity = parseQuantity(q);
        } catch {
          throw new BusinessError(`Menge „${q}“ ist ungültig`);
        }
      }
      return { serviceId: sid, quantity };
    });
    const n = await executeServices(
      sql,
      {
        siteId: id,
        token: str(b, 'token') ?? randomUUID(),
        dateFrom: str(b, 'date_from') ?? '',
        dateTo: str(b, 'date_to'),
        items,
      },
      c.get('actor'),
    );
    return back(c, `/objekte/${id}/leistungen`, {
      ok: `${anz(n, 'Leistung', 'Leistungen')} verrichtet und vorgemerkt – Rechnungsentwurf unten oder unter Rechnungen → Entwürfe.`,
    });
  });

  app.post(`/ausfuehrungen/:id{${UUID}}/loeschen`, async (c) => {
    const b = await c.req.parseBody();
    await deleteExecution(sql, c.req.param('id'), c.get('actor'));
    const target =
      typeof b.back === 'string' && /^\/objekte\/[0-9a-f-]{36}\/leistungen$/.test(b.back)
        ? b.back
        : '/rechnungen/entwuerfe';
    return back(c, target, { ok: 'Vorgemerkte Ausführung zurückgenommen.' });
  });

  // Leistung kopieren (Ahmed 09.10.): neue ID, Formular mit den Werten der Vorlage, auch in ein anderes Objekt des Kunden
  // Mehrere Leistungen in einem Schritt (Ahmed 02.12.)
  app.get(`/objekte/:id{${UUID}}/leistungen/mehrere`, (c) =>
    sitePage(c, 'leistungen', async (s) => (
      <>
        <h3 style="margin-top:0">Leistungen hinzufügen</h3>
        <ServiceMultiForm
          siteId={s.id}
          formId={randomUUID()}
          types={await listServiceTypes(sql)}
          today={todayBerlin()}
        />
      </>
    )),
  );

  app.post(`/objekte/:id{${UUID}}/leistungen/mehrere`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const all = await c.req.parseBody({ all: true });
    const arr = (k: string) => {
      const v = all[k];
      return (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => (typeof x === 'string' ? x : ''));
    };
    const one = (k: string) => arr(k).at(-1) ?? '';
    const formId = one('form_id');
    if (!/^[0-9a-f-]{36}$/.test(formId)) throw new BusinessError('Formular ungültig – bitte neu öffnen');
    const types = arr('r_type');
    const descs = arr('r_desc');
    const cycles = arr('r_cycle');
    const units = arr('r_unit');
    const qtys = arr('r_qty');
    const prices = arr('r_price');
    const labors = arr('r_labor');
    const notes = arr('r_note');
    const typeLabor = new Map(
      (await listServiceTypes(sql)).map((t) => [
        t.id,
        (t as { labor_share_bp?: number | null }).labor_share_bp,
      ]),
    );
    const rows: { n: number; data: NonNullable<ReturnType<typeof serviceInput.safeParse>['data']> }[] = [];
    const errs: string[] = [];
    types.forEach((t, i) => {
      if (!t && !(prices[i] ?? '').trim()) return; // leere Zeile
      const parsed = serviceInput.safeParse({
        description: descs[i] ?? '',
        service_type_id: t,
        billing_cycle: cycles[i] || 'monatlich',
        unit_code: units[i] || 'LS',
        quantity: (qtys[i] ?? '').trim() || '1',
        unit_price: prices[i] ?? '',
        labor_share: labors[i] ?? '',
        note: notes[i] ?? '',
        valid_from: one('valid_from'),
        valid_to: one('valid_to'),
        always_unfinished: '',
        version: '',
      });
      if (!parsed.success) {
        errs.push(`Zeile ${i + 1}: ${parsed.error.issues.map((x) => x.message).join(', ')}`);
        return;
      }
      if (parsed.data.labor_share == null) {
        const d = parsed.data.service_type_id ? typeLabor.get(parsed.data.service_type_id) : null;
        if (d == null) {
          errs.push(`Zeile ${i + 1}: Lohnkostenanteil fehlt – bitte in % eintragen (z. B. 80)`);
          return;
        }
        parsed.data.labor_share = d;
      }
      rows.push({ n: i, data: parsed.data });
    });
    if (errs.length) throw new BusinessError(errs.join('\n'));
    if (!rows.length) throw new BusinessError('Keine Leistung eingetragen');
    // erst alle prüfen, dann speichern; feste ID je Formular + Zeile → doppelt absenden legt nichts doppelt an
    for (const r of rows)
      await saveService(sql, uuidFrom(`leistungen-mehrere:${formId}:${r.n}`), id, r.data, c.get('actor'));
    return back(c, `/objekte/${id}/leistungen`, {
      ok: rows.length === 1 ? 'Leistung angelegt.' : `${rows.length} Leistungen angelegt.`,
    });
  });

  app.get(`/objekte/:id{${UUID}}/leistungen/kopieren`, async (c) => {
    const von = c.req.query('von') ?? '';
    const ziel = c.req.query('ziel') ?? c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(von) || !/^[0-9a-f-]{36}$/.test(ziel))
      return c.redirect(`/objekte/${c.req.param('id')}/leistungen`);
    return c.redirect(`/objekte/${ziel}/leistungen/${randomUUID()}?kopie=${von}`);
  });

  app.get(`/objekte/:id{${UUID}}/leistungen/:sid{${UUID}}`, (c) =>
    sitePage(c, 'leistungen', async (s) => {
      let sv = (await getService(sql, c.req.param('sid'))) ?? null;
      if (sv && sv.site_id !== s.id) throw new BusinessError('Leistung gehört zu einem anderen Objekt');
      let copy = false;
      const kopie = c.req.query('kopie');
      if (!sv && kopie && /^[0-9a-f-]{36}$/.test(kopie)) {
        const src = await getService(sql, kopie);
        const [srcSite] = src
          ? await sql<{ customer_id: string }[]>`select customer_id from app.sites where id = ${src.site_id}`
          : [];
        if (src && srcSite?.customer_id === s.customer_id) {
          sv = src;
          copy = true;
        }
      }
      const [types, groups, targets, buyer] = await Promise.all([
        listServiceTypes(sql),
        listInvoiceGroups(sql, s.customer_id),
        sql<{ id: string; site_no: string; name: string }[]>`
          select id, site_no, name from app.sites where customer_id = ${s.customer_id} and active order by site_no`,
        buildBuyerSnapshot(sql, s.customer_id, s.id).catch(() => null),
      ]);
      return (
        <ServiceForm
          defaultAddress={
            buyer
              ? {
                  name: buyer.name,
                  name2: buyer.name2,
                  contactName: buyer.contactName,
                  street: buyer.street,
                  postalCode: buyer.postalCode,
                  city: buyer.city,
                }
              : undefined
          }
          siteId={s.id}
          id={c.req.param('sid')}
          sv={sv}
          types={types}
          groups={groups}
          today={todayBerlin()}
          siteNo={s.site_no}
          copy={copy}
          copyTargets={targets}
        />
      );
    }),
  );

  app.post(`/objekte/:id{${UUID}}/abrechnen`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const month = String(b.monat ?? '');
    if (!/^\d{4}-\d{2}$/.test(month)) throw new BusinessError('Abrechnungsmonat ungültig');
    const date = typeof b.datum === 'string' && b.datum ? b.datum : null;
    await releaseVoidedRuns(sql, id, month, c.get('actor'));
    const r = await runMonthly(sql, month, c.get('actor'), { siteIds: [id], invoiceDate: date });
    if (r.created.length === 1) {
      return back(c, `/rechnungen/${r.created[0]!.invoiceId}`, { ok: 'Rechnungsentwurf erstellt.' });
    }
    return back(c, `/objekte/${id}/leistungen?monat=${month}`, {
      ...(r.created.length || r.appended.length
        ? {
            ok: [
              r.created.length ? `${r.created.length} Rechnungsentwürfe erstellt.` : '',
              r.appended.length
                ? `Fehlende Leistungen an ${r.appended.length} vorhandenen Entwurf angehängt.`
                : '',
            ]
              .filter(Boolean)
              .join(' '),
          }
        : r.failed.length
          ? {}
          : { ok: 'Nichts mehr abzurechnen.' }),
      ...(r.failed.length ? { fehler: r.failed.map((f) => `${f.siteName}: ${f.reason}`).join('\n') } : {}),
    });
  });

  // Leistungsarten (Stammliste)
  app.get('/einstellungen/leistungsarten', async (c) => {
    const types = await listServiceTypes(sql, true);
    return page(
      c,
      'Leistungsarten',
      'rechnungen',
      <>
        <PageHead title="Leistungsarten" />
        <p class="mut" style="max-width:780px">
          Leistungsarten ordnen die Leistungen an den Objekten (Auswertung, Nachkalkulation). Der
          Lohnkostenanteil ist die Vorgabe, wenn an der Leistung nichts eingetragen ist. Bei „Sonderreinigung“
          angehakte Leistungsarten zählen in der Nachkalkulation mit ihrem Umsatz beim internen Objekt
          „Sonderreinigung“ (dort laufen auch Zeiten und Kosten der Sonderreiniger), nicht beim Kunden-Objekt.
        </p>
        <p class="mut small" style="max-width:780px">
          Einheit, übliche Abrechnung, Standardtext und Arbeitsschein werden bei neuen Leistungen
          vorgeschlagen. Einen Preis gibt es hier bewusst nicht – er steht je Objekt bzw. im Angebot. Beim
          Anlegen einer Leistung zeigt die App, was wir für diese Leistungsart bisher verlangen.
        </p>
        <div class="tbl" style="max-width:1100px">
          <table>
            <thead>
              <tr>
                <th>Leistungsart</th>
                <th>Einheit</th>
                <th>übliche Abrechnung</th>
                <th class="r">Lohnkostenanteil %</th>
                <th>Arbeitsschein</th>
                <th>Sonderreinigung</th>
                <th>aktiv</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {[...types, null].map((t) => {
                const tid = t?.id ?? randomUUID();
                const f = `st-${tid.slice(0, 8)}`;
                return (
                  <tr>
                    <td>
                      <form id={f} method="post" action={`/einstellungen/leistungsarten/${tid}`}></form>
                      <input type="hidden" form={f} name="version" value={String(t?.version ?? '')} />
                      <input
                        form={f}
                        name="name"
                        value={t?.name ?? ''}
                        placeholder="neue Leistungsart"
                        aria-label="Leistungsart"
                      />
                      <details class="lt-text">
                        <summary class="small">
                          {t?.default_text ? 'Standardtext ✓' : 'Standardtext …'}
                        </summary>
                        <textarea
                          form={f}
                          name="default_text"
                          rows={3}
                          maxlength={1000}
                          aria-label="Standardtext für Angebot und Rechnung"
                          placeholder="Text, der bei neuen Leistungen als Beschreibung vorgeschlagen wird"
                        >
                          {t?.default_text ?? ''}
                        </textarea>
                      </details>
                    </td>
                    <td style="width:130px">
                      <select form={f} name="unit_code" aria-label="Einheit">
                        <option value="">–</option>
                        {Object.entries(UNIT_LABELS).map(([k, v]) => (
                          <option value={k} selected={t?.unit_code === k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style="width:150px">
                      <select form={f} name="default_cycle" aria-label="übliche Abrechnung">
                        <option value="">–</option>
                        {Object.entries(CYCLE_LABEL).map(([k, v]) => (
                          <option value={k} selected={t?.default_cycle === k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style="width:150px">
                      <input
                        form={f}
                        name="labor_share"
                        class="right"
                        value={
                          t?.labor_share_bp != null ? String(t.labor_share_bp / 100).replace('.', ',') : ''
                        }
                        aria-label="Lohnkostenanteil"
                      />
                    </td>
                    <td style="width:100px">
                      <input
                        type="checkbox"
                        form={f}
                        name="work_report"
                        checked={!!t?.work_report}
                        aria-label="Arbeitsschein üblich"
                      />
                    </td>
                    <td style="width:120px">
                      <input
                        type="checkbox"
                        form={f}
                        name="special_cleaning"
                        checked={!!t?.special_cleaning}
                        aria-label="zählt als Sonderreinigung"
                      />
                    </td>
                    <td style="width:70px">
                      <input
                        type="checkbox"
                        form={f}
                        name="active"
                        checked={t ? t.active : true}
                        aria-label="aktiv"
                      />
                    </td>
                    <td style="width:110px">
                      <button class="btn sm sec" form={f}>
                        {t ? 'Speichern' : 'Anlegen'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>,
    );
  });

  app.post(`/einstellungen/leistungsarten/:tid{${UUID}}`, async (c) => {
    const b = await c.req.parseBody();
    const ls =
      typeof b.labor_share === 'string' && b.labor_share.trim()
        ? Number(b.labor_share.replace(',', '.'))
        : null;
    if (ls != null && (!Number.isFinite(ls) || ls < 0 || ls > 100))
      throw new BusinessError('Lohnkostenanteil bitte in % (0–100)');
    await saveServiceType(sql, c.req.param('tid'), {
      name: String(b.name ?? ''),
      laborShareBp: ls == null ? null : Math.round(ls * 100),
      active: b.active === 'on',
      specialCleaning: b.special_cleaning === 'on',
      unitCode: typeof b.unit_code === 'string' && b.unit_code in UNIT_LABELS ? b.unit_code : null,
      defaultText: typeof b.default_text === 'string' ? b.default_text : null,
      defaultCycle:
        typeof b.default_cycle === 'string' && b.default_cycle in CYCLE_LABEL ? b.default_cycle : null,
      workReport: b.work_report === 'on',
      expectedVersion: typeof b.version === 'string' && b.version ? Number(b.version) : null,
    });
    return back(c, '/einstellungen/leistungsarten', { ok: 'Gespeichert.' });
  });

  // Regiestundensätze (Ahmed 19.11.): mehrere je Objekt, auf Wunsch für alle aktiven Objekte des Kunden
  app.post(`/objekte/:id{${UUID}}/leistungen/regiesaetze`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const s = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '');
    const token = /^[0-9a-f-]{36}$/.test(s('token')) ? s('token') : randomUUID();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(s('valid_from')) ? s('valid_from') : todayBerlin();
    const to = /^\d{4}-\d{2}-\d{2}$/.test(s('valid_to')) ? s('valid_to') : null;
    let price: bigint;
    try {
      price = parseEuro(s('unit_price'));
    } catch {
      return back(c, `/objekte/${id}/leistungen#regiesaetze`, {
        fehler: 'Stundensatz ungültig (z. B. 32,50)',
      });
    }
    const [site] = await sql<{ customer_id: string }[]>`select customer_id from app.sites where id = ${id}`;
    if (!site) return c.redirect('/objekte');
    const ids =
      s('alle') === '1'
        ? (
            await sql<{ id: string }[]>`
              select id from app.sites where customer_id = ${site.customer_id} and active order by site_no`
          ).map((x) => x.id)
        : [id];
    try {
      const r = await addRegieRates(
        sql,
        ids,
        {
          description: s('description'),
          priceCents: price,
          validFrom: from,
          validTo: to,
          note: s('note') || null,
        },
        token,
        c.get('actor'),
      );
      return back(c, `/objekte/${id}/leistungen#regiesaetze`, {
        ok:
          ids.length > 1
            ? `Regiestundensatz bei ${r.created} Objekten angelegt${r.skipped ? `, ${r.skipped} hatten ihn schon` : ''}.`
            : r.created
              ? 'Regiestundensatz angelegt.'
              : 'Diesen Regiestundensatz gibt es am Objekt schon.',
      });
    } catch (e) {
      if (e instanceof BusinessError)
        return back(c, `/objekte/${id}/leistungen#regiesaetze`, { fehler: e.message });
      throw e;
    }
  });

  app.post(`/objekte/:id{${UUID}}/leistungen/:sid{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    // mehrere Wochentage (work_days) → alle Werte; sonst je Feld der letzte
    const all = await c.req.parseBody({ all: true });
    const body = Object.fromEntries(
      Object.entries(all).map(([k, v]) => [
        k,
        Array.isArray(v) && k !== 'work_days' && k !== 'no_bill_months' ? v[v.length - 1] : v,
      ]),
    ) as Record<string, string | File | (string | File)[]>;
    const parsed = serviceInput.safeParse(body);
    if (!parsed.success) throw new BusinessError(parsed.error.issues.map((i) => i.message).join('\n'));
    const billAddress = body.bill_custom === 'on' ? parseBillAddress(body as Record<string, unknown>) : null;
    if (parsed.data.labor_share == null) {
      // Pflichtfeld (Ahmed 08.10.): leer → Vorgabe der Leistungsart, sonst Fehler
      const [t] = parsed.data.service_type_id
        ? await sql<{ labor_share_bp: number | null }[]>`
            select labor_share_bp from app.service_types where id = ${parsed.data.service_type_id}`
        : [];
      if (t?.labor_share_bp == null)
        throw new BusinessError('Lohnkostenanteil fehlt – bitte in % eintragen (z. B. 80)');
      parsed.data.labor_share = t.labor_share_bp;
    }
    if (body.attach_timesheet_field === '1') parsed.data.attach_timesheet = body.attach_timesheet === 'on';
    if (body.auto_invoice_field === '1') parsed.data.auto_invoice = body.auto_invoice === 'on';
    if (body.no_bill_months_field === '1') parsed.data.no_bill_months ??= [];
    await saveService(sql, c.req.param('sid'), id, parsed.data, c.get('actor'), billAddress);
    return back(c, `/objekte/${id}/leistungen`, { ok: 'Leistung gespeichert.' });
  });

  app.post(`/leistungen/:sid{${UUID}}/aktiv`, async (c) => {
    const body = await c.req.parseBody();
    await setServiceActive(sql, c.req.param('sid'), body.active === 'true', c.get('actor'));
    return back(c, `/objekte/${String(body.site_id)}/leistungen`, { ok: 'Leistung aktualisiert.' });
  });

  registerNoteRoutes(ctx, '/objekte', 'site', sitePage);
  tasksRoute('/objekte', 'site', sitePage as unknown as typeof customerPage, (s: { name: string }) => s.name);

  app.get(`/objekte/:id{${UUID}}/rechnungen`, (c) =>
    sitePage(c, 'rechnungen', async (s) => (
      <>
        <EntityInvoices
          rows={await entityInvoices(sql, { siteId: s.id })}
          months={await invoiceMonths(sql, { siteId: s.id })}
          showSite={false}
          newHref={`/neu?typ=rechnung&kunde=${s.customer_id}&objekt=${s.id}`}
          showAll={c.req.query('alle') === '1'}
        />
      </>
    )),
  );
}
