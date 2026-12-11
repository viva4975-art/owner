-- Nachkalkulation (Ahmed 11.12.): Eingangsrechnungen, die an einer NU-Bestellung hängen bzw. von einem
-- Nachunternehmer mit Kostenart „Sonstiges“ stammen, zählen als Nachunternehmer-Kosten (sonst standen sie unter
-- „Sonstiges“ und die NU-Spalte blieb leer). Steuern, Material, Geräte, Fahrzeuge, Miete bleiben wie erfasst.
create or replace view app.booked_cost_lines with (security_invoker = true) as
  select a.site_id, a.cost_center_id, a.month, a.net_cents,
         case
           when i.category::text = 'sonstiges'
            and (i.subcontract_id is not null
                 or exists (select 1 from app.incoming_invoice_subcontracts x where x.incoming_invoice_id = i.id)
                 or exists (select 1 from app.suppliers su where su.id = i.supplier_id and su.kind = 'nachunternehmer'))
           then 'nachunternehmer'
           when i.category::text not in ('umsatzsteuer', 'koerperschaftsteuer', 'nachunternehmer')
            and (i.subcontract_id is not null
                 or exists (select 1 from app.incoming_invoice_subcontracts x where x.incoming_invoice_id = i.id))
           then 'nachunternehmer'
           else i.category::text
         end as category,
         'eingang'::text as source, i.id as ref_id
    from app.incoming_cost_lines a join app.incoming_invoices i on i.id = a.incoming_invoice_id
   where i.status in ('erfasst', 'freigegeben', 'bezahlt')
  union all
  select b.site_id, b.cost_center_id, b.month, b.net_cents, b.category, 'bank'::text, b.bank_transaction_id
    from app.bank_cost_allocations b join app.bank_transactions t on t.id = b.bank_transaction_id
   where t.status = 'ignoriert' and t.assigned_kind = 'kosten';
