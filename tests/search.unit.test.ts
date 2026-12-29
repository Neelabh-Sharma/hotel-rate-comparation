import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { MockActivityEnvironment } from '@temporalio/testing';
import { DefaultLogger } from '@temporalio/worker';
import { parseSearch, type Supplier, type SupplierResult } from '../shared/contracts';
import { cheapest, compare } from '../server/compare';
import { createActivities } from '../server/activities';
import { createApp, type SearchHandle } from '../server/app';

const input = { city: 'Paris', checkIn: '2030-02-04', checkOut: '2030-02-07', scenario: 'normal' } as const;
const hotel = { hotelId: 'h2', name: 'Park Hotel', price: 120 };
const priced = (supplier: Supplier, price: number) => cheapest(supplier, [{ ...hotel, price }]);
const aFailed: SupplierResult = { supplier: 'A', status: 'failed' };
const bFailed: SupplierResult = { supplier: 'B', status: 'failed' };

describe('rate selection', () => {
  it('selects the cheapest hotel, ordering equal prices by hotel ID', () => {
    const hotels = [{ ...hotel, price: 300 }, hotel, { ...hotel, hotelId: 'h1' }];
    const result = cheapest('A', hotels);
    assert.deepEqual(result, { status: 'available', offer: { ...hotel, hotelId: 'h1', supplier: 'A' } });
  });
  it('selects A when cheaper', () => assert.equal(compare([priced('A', 98), priced('B', 99)])?.best?.supplier, 'A'));
  it('selects B when cheaper', () => assert.equal(compare([priced('A', 98), priced('B', 95)])?.best?.supplier, 'B'));
  it('prefers A on a tie even if B finished first', () => {
    assert.equal(compare([priced('B', 98), priced('A', 98)])?.best?.supplier, 'A');
  });
  it('keeps B if A failed', () => assert.equal(compare([aFailed, priced('B', 110)])?.best?.supplier, 'B'));
  it('returns a failure when both failed', () => assert.equal(compare([aFailed, bFailed]), null));
  it('uses available inventory when B is empty', () => {
    assert.equal(compare([priced('A', 72), cheapest('B', [])])?.best?.price, 72);
  });
  it('distinguishes two empty lists from failure', () => {
    assert.equal(compare([cheapest('A', []), cheapest('B', [])])?.message, 'No hotels found');
  });
  it('preserves partial coverage when one failed and the other was empty', () => {
    const result = compare([aFailed, cheapest('B', [])]);
    assert.equal(result?.message, 'No hotels found');
    assert.deepEqual(result?.suppliers[0], aFailed);
  });
  it('keeps A after a B timeout', () => {
    assert.equal(compare([priced('A', 88), { supplier: 'B', status: 'timeout' }])?.best?.price, 88);
  });
});

describe('request validation', () => {
  it('normalizes city whitespace and accepts leap days', () => {
    assert.deepEqual(parseSearch({ city: ' São   Paulo ', checkIn: '2032-02-29', checkOut: '2032-03-01' }),
      { city: 'São Paulo', checkIn: '2032-02-29', checkOut: '2032-03-01' });
  });
  it('rejects missing cities, impossible dates and nonpositive stays', () => {
    for (const patch of [{ city: ' ' }, { city: 15 }, { checkIn: '2030-02-30' },
      { checkIn: '2029-02-29' }, { checkOut: input.checkIn }, { checkOut: '2028-01-01' }]) {
      assert.equal(typeof parseSearch({ ...input, ...patch }), 'string');
    }
  });
});

describe('HTTP activity', () => {
  const { fetchHotels } = createActivities('http://supplier.test');
  const environment = (attempt = 1) => new MockActivityEnvironment(
    { attempt, heartbeatTimeoutMs: 2000 }, { logger: new DefaultLogger('ERROR') });

  it('propagates attempt numbers and allows a third try after two 503s', async t => {
    const attempts: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: URL, opts: RequestInit) => {
      const attempt = new Headers(opts.headers).get('x-supplier-attempt')!;
      attempts.push(attempt);
      return attempt === '3' ? Response.json([hotel]) : new Response(null, { status: 503 });
    });
    for (const attempt of [1, 2]) {
      await assert.rejects(environment(attempt).run(fetchHotels, 'A', input),
        error => error instanceof ApplicationFailure && !error.nonRetryable);
    }
    assert.deepEqual(await environment(3).run(fetchHotels, 'A', input), [hotel]);
    assert.deepEqual(attempts, ['1', '2', '3']);
  });

  it('rejects malformed prices without retrying', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json([{ ...hotel, price: -1 }]));
    await assert.rejects(environment().run(fetchHotels, 'A', input),
      error => error instanceof ApplicationFailure && error.nonRetryable === true);
  });

  it('sends a heartbeat and aborts the underlying fetch on cancellation', async t => {
    const env = environment();
    let heartbeats = 0;
    env.on('heartbeat', () => heartbeats++);
    t.mock.method(globalThis, 'fetch', async (_url: URL, opts: RequestInit) => {
      const signal = opts.signal!;
      queueMicrotask(() => env.cancel());
      await once(signal, 'abort');
      signal.throwIfAborted();
    });
    await assert.rejects(env.run(fetchHotels, 'A', input), CancelledFailure);
    assert.ok(heartbeats >= 1);
  });
});

it('cancels even when the client leaves before Temporal returns a handle', { timeout: 3000 }, async t => {
  let started!: () => void;
  const pendingStart = new Promise<void>(resolve => { started = resolve; });
  let complete!: (handle: SearchHandle) => void;
  const handle = new Promise<SearchHandle>(resolve => { complete = resolve; });
  let cancel!: () => void;
  const cancelled = new Promise<void>(resolve => { cancel = resolve; });
  const server = createApp(() => { started(); return handle; }).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/search-hotels';
  const controller = new AbortController();
  const request = fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input), signal: controller.signal });
  await pendingStart;
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  complete({
    async cancel() { cancel(); },
    async result() { await cancelled; throw new CancelledFailure('Cancelled'); },
  });
  await cancelled;
});
