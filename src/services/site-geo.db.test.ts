import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { DEMO } from './seed.js';
import { firstHouseNumber, locateSites } from './site-geo.js';
import { dbAvailable, freshDatabase } from './testing.js';

describe('Hausnummer', () => {
  it('nimmt die erste Hausnummer', () => {
    expect(firstHouseNumber('Arnold-Sommerfeld-Str. 11/15')).toBe('Arnold-Sommerfeld-Str. 11');
    expect(firstHouseNumber('Straße des 17. Juni 135')).toMatch(/^Straße des 17/);
    expect(firstHouseNumber('Musterweg 58a')).toBe('Musterweg 58a');
    expect(firstHouseNumber('Musterweg 3-5')).toBe('Musterweg 3');
  });
});

describe.skipIf(!(await dbAvailable()))('Standort aus der Adresse', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });
  const geo = async (id: string) =>
    (
      await sql<{ lat: number | null; src: string | null }[]>`
        select geo_lat::float8 as lat, geo_source as src from app.sites where id = ${id}`
    )[0]!;
  let calls = 0;
  const answer = (house: boolean) => async () => {
    calls++;
    return new Response(
      JSON.stringify([{ lat: '48.1', lon: '11.5', address: house ? { house_number: '1' } : {} }]),
    );
  };

  it('nur Treffer mit Hausnummer, von Hand gesetzt bleibt, Adressänderung sucht neu', async () => {
    await sql`update app.sites set street = 'Musterstr. 1', postal_code = '80331', city = 'München'`;
    await sql`update app.sites set geo_lat = 47, geo_lng = 11, geo_source = 'hand' where id = ${DEMO.siteHq}`;
    const r = await locateSites(sql, { fetcher: answer(true), pauseMs: 0 });
    expect(r.found).toBeGreaterThan(0);
    expect(await geo(DEMO.siteHq)).toEqual({ lat: 47, src: 'hand' });
    const n = calls;
    await locateSites(sql, { fetcher: answer(true), pauseMs: 0 });
    expect(calls).toBe(n); // nichts doppelt gesucht
    const [other] = await sql<
      { id: string }[]
    >`select id from app.sites where geo_source = 'adresse' limit 1`;
    await sql`update app.sites set street = 'Neue Str. 9' where id = ${other!.id}`;
    expect(await locateSites(sql, { fetcher: answer(false), pauseMs: 0 })).toEqual({ found: 0, missing: 1 });
    expect(await geo(other!.id)).toEqual({ lat: null, src: null });
  });
});
