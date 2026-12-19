import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import {
  createKeyBundle,
  nextFreeSlot,
  usedBoxSlots,
  deleteKey,
  getKey,
  keyAction,
  keyLog,
  saveKey,
  setKeyBoxSlot,
  transferKeys,
} from './inventory.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();
const A = '00000000-0000-4000-8000-00000000cf01';
const B = '00000000-0000-4000-8000-00000000cf02';
const K1 = '00000000-0000-4000-8000-00000000cf11';
const K2 = '00000000-0000-4000-8000-00000000cf12';
const K3 = '00000000-0000-4000-8000-00000000cf13';

describe.skipIf(!available)('Schlüssel: Kasten, Übergabe, Löschen', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, employment_type)
              values (${A}, '8801', 'Olaf', 'Alt', '2026-01-01', 'vollzeit'),
                     (${B}, '8802', 'Doris', 'Dittmann', '2026-01-01', 'vollzeit')`;
    for (const [id, n] of [
      [K1, '1'],
      [K2, '2'],
      [K3, '3'],
    ] as const)
      await saveKey(
        sql,
        id,
        { site_id: DEMO.siteSchool, description: `Tür ${n}`, quantity: '1', box_slot: n === '3' ? '12' : '' },
        null,
        't',
      );
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('Kasten-Nr. bleibt bei Formular ohne Feld, Rückgabe setzt sie', async () => {
    expect((await getKey(sql, K3))!.box_slot).toBe('12');
    await saveKey(sql, K3, { site_id: DEMO.siteSchool, description: 'Tür 3b', quantity: '1' }, null, 't');
    expect((await getKey(sql, K3))!.box_slot).toBe('12');
    await setKeyBoxSlot(sql, K1, ' 7 ', 't');
    expect((await getKey(sql, K1))!.box_slot).toBe('7');
  });

  it('markierte Schlüssel an andere Person übergeben', async () => {
    await keyAction(sql, K1, 'ausgabe', A, '2026-11-01', null, 't');
    await keyAction(sql, K2, 'ausgabe', A, '2026-11-01', null, 't');
    const r = await transferKeys(sql, [K1, K2, K3], B, null, '2026-12-01', 't');
    expect(r.moved).toBe(3);
    for (const id of [K1, K2, K3]) expect((await getKey(sql, id))!.holder_employee_id).toBe(B);
    const log = await keyLog(sql, K1);
    expect(log.map((l) => l.action).sort()).toEqual(['ausgabe', 'ausgabe', 'rueckgabe']);
    const again = await transferKeys(sql, [K1], B, null, '2026-12-01', 't');
    expect(again.moved).toBe(0);
    expect(again.skipped[0]).toContain('schon');
  });

  it('ausgegebenen Test-Schlüssel löschen bucht Rückgabe und blendet aus', async () => {
    await deleteKey(sql, K2, 't');
    const [k] = await sql<{ deleted_at: Date | null; holder_employee_id: string | null }[]>`
      select deleted_at, holder_employee_id from app.keys where id = ${K2}`;
    expect(k!.deleted_at).not.toBeNull();
    expect(k!.holder_employee_id).toBeNull();
  });

  it('Bund: mehrere Schlüssel mit eigener Nummer, doppelt absenden legt nichts doppelt an', async () => {
    const rows = [
      { key_mark: '1234-01', description: 'Haupteingang', quantity: 1, box_slot: '5' },
      { key_mark: '1234-02', description: '', quantity: 2, box_slot: null },
      { key_mark: '', description: '', quantity: 1, box_slot: '' },
    ];
    const r = await createKeyBundle(sql, 'form-1', DEMO.siteSchool, 'Bund HM', rows, B, '2026-12-01', 't');
    expect(r.created).toBe(2);
    const again = await createKeyBundle(
      sql,
      'form-1',
      DEMO.siteSchool,
      'Bund HM',
      rows,
      B,
      '2026-12-01',
      't',
    );
    expect(again.created).toBe(0);
    expect(again.keyNos).toEqual(r.keyNos);
    const ks = await sql<
      { key_no: string; key_mark: string; bundle: string; description: string; holder_employee_id: string }[]
    >`
      select key_no, key_mark, bundle, description, holder_employee_id from app.keys where bundle = 'Bund HM' order by key_no`;
    expect(ks.map((k) => k.key_mark)).toEqual(['1234-01', '1234-02']);
    expect(ks[1]!.description).toBe('Bund HM');
    expect(ks.every((k) => k.holder_employee_id === B)).toBe(true);
    expect(new Set(ks.map((k) => k.key_no)).size).toBe(2);
    await expect(
      createKeyBundle(sql, 'form-2', DEMO.siteSchool, null, [rows[0]!, rows[0]!], null, '2026-12-01', 't'),
    ).rejects.toThrow('doppelt');
  });

  it('ohne Bund: Beschreibung aus der Nummer, interne Nummer nicht änderbar', async () => {
    const r = await createKeyBundle(
      sql,
      'form-3',
      DEMO.siteSchool,
      null,
      [{ key_mark: 'X-9', description: '', quantity: 1, box_slot: null }],
      null,
      '2026-12-01',
      't',
    );
    const [k] = await sql<{ id: string; key_no: string; description: string; site_id: string }[]>`
      select id, key_no, description, site_id from app.keys where key_mark = 'X-9'`;
    expect(k!.description).toBe('Schlüssel X-9');
    expect(k!.key_no).toBe(r.keyNos[0]);
    await saveKey(
      sql,
      k!.id,
      { site_id: k!.site_id, key_no: 'GEAENDERT', description: 'Tür', quantity: '1' },
      null,
      't',
    );
    const [k2] = await sql<{ key_no: string }[]>`select key_no from app.keys where id = ${k!.id}`;
    expect(k2!.key_no).toBe(k!.key_no);
  });

  it('Schlüsselbund: alle Schlüssel unter einer internen Nummer', async () => {
    const rows = [
      { key_mark: 'B-1', description: 'Haupteingang', quantity: 2, box_slot: '77' },
      { key_mark: 'B-2', description: 'Keller', quantity: 1, box_slot: null },
    ];
    const r = await createKeyBundle(
      sql,
      'form-4',
      DEMO.siteSchool,
      'Bund Reinigung',
      rows,
      null,
      '2026-12-01',
      't',
      'bund',
    );
    expect(r.created).toBe(1);
    expect(r.keyNos).toHaveLength(1);
    const again = await createKeyBundle(
      sql,
      'form-4',
      DEMO.siteSchool,
      'Bund Reinigung',
      rows,
      null,
      '2026-12-01',
      't',
      'bund',
    );
    expect(again.created).toBe(0);
    expect(again.keyNos).toEqual(r.keyNos);
    const ks = await sql<
      {
        key_no: string;
        key_mark: string;
        description: string;
        quantity: number;
        box_slot: string;
        notes: string;
      }[]
    >`
      select key_no, key_mark, description, quantity, box_slot, notes from app.keys where bundle = 'Bund Reinigung'`;
    expect(ks).toHaveLength(1);
    expect(ks[0]!.key_mark).toBe('B-1, B-2');
    expect(ks[0]!.quantity).toBe(3);
    expect(ks[0]!.box_slot).toBe('77');
    expect(ks[0]!.description).toBe('Bund Reinigung');
    expect(ks[0]!.notes).toContain('B-2 – Keller');
  });

  it('Kasten-Nr.: nie doppelt, automatisch die nächste freie, Bund eine Nr.', async () => {
    const used = await usedBoxSlots(sql);
    const free = nextFreeSlot(used);
    const r = await createKeyBundle(
      sql,
      'form-slot-1',
      DEMO.siteSchool,
      null,
      [
        { key_mark: 'K-1', description: 'A', quantity: 1, box_slot: null },
        { key_mark: 'K-2', description: 'B', quantity: 1, box_slot: null },
      ],
      null,
      '2026-12-01',
      't',
    );
    const slots = await sql<{ box_slot: string }[]>`
      select box_slot from app.keys where key_no = any(${r.keyNos}) order by key_no`;
    expect(slots[0]!.box_slot).toBe(free);
    expect(slots[1]!.box_slot).not.toBe(free);
    await expect(
      createKeyBundle(
        sql,
        'form-slot-2',
        DEMO.siteSchool,
        null,
        [{ key_mark: 'K-9', description: 'C', quantity: 1, box_slot: `0${free}` }],
        null,
        '2026-12-01',
        't',
      ),
    ).rejects.toThrow(/schon belegt/);
    await expect(
      createKeyBundle(
        sql,
        'form-slot-3',
        DEMO.siteSchool,
        null,
        [
          { key_mark: 'K-7', description: 'C', quantity: 1, box_slot: '900' },
          { key_mark: 'K-8', description: 'D', quantity: 1, box_slot: '900' },
        ],
        null,
        '2026-12-01',
        't',
      ),
    ).rejects.toThrow(/doppelt/);
    const b = await createKeyBundle(
      sql,
      'form-slot-4',
      DEMO.siteSchool,
      'Bund X',
      [
        { key_mark: 'X-1', description: 'C', quantity: 1, box_slot: null },
        { key_mark: 'X-2', description: 'D', quantity: 1, box_slot: null },
      ],
      null,
      '2026-12-01',
      't',
      'bund',
    );
    const [bk] = await sql<
      { box_slot: string }[]
    >`select box_slot from app.keys where key_no = ${b.keyNos[0]!}`;
    expect(bk!.box_slot).toBe(nextFreeSlot(new Set(Object.keys(used).concat(slots.map((x) => x.box_slot)))));
  });
});
