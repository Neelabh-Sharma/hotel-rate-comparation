import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WorkflowFailedError } from '@temporalio/client';
import { CancelledFailure } from '@temporalio/common';
import { localTemporal } from '../scripts/local';
import type { TestWorkflowEnvironment } from '@temporalio/testing';
import { DefaultLogger, Runtime, Worker } from '@temporalio/worker';
import { createApp } from '../server/app';
import { startSearch, workerOptions } from '../server/temporal';
import type { Scenario, SearchResult } from '../shared/contracts';

const query = { city: 'New Delhi', checkIn: '2030-04-08', checkOut: '2030-04-11' };
const options = {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(query),
};

async function eventually(predicate: () => boolean, timeout = 3000) {
  const end = Date.now() + timeout;
  while (!predicate()) {
    assert.ok(Date.now() < end, 'Expected event did not occur within ' + timeout + ' ms');
    await delay(20);
  }
}

describe('HTTP → Temporal → both HTTP suppliers', { timeout: 90000 }, () => {
  let env: TestWorkflowEnvironment;
  let worker: Worker;
  let running: Promise<void>;
  let base: string;
  let lastHandle: Awaited<ReturnType<typeof startSearch>> | undefined;
  const calls: string[] = [];
  const aborted: string[] = [];
  const app = createApp(async input => {
    lastHandle = await startSearch(env.client, input);
    return lastHandle;
  });
  const server = createServer((req, res) => {
    const supplier = req.url?.match(/^\/supplier([AB])\/hotels/)?.[1];
    if (supplier) {
      calls.push(supplier + req.headers['x-supplier-attempt']);
      res.once('close', () => { if (!res.writableEnded) aborted.push(supplier); });
    }
    app(req, res);
  });

  before(async () => {
    Runtime.install({ logger: new DefaultLogger('ERROR') });
    env = await localTemporal();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    worker = await Worker.create({
      ...workerOptions(env.nativeConnection, base), namespace: env.namespace ?? 'default',
    });
    running = worker.run();
  });

  beforeEach(() => {
    calls.length = aborted.length = 0;
    lastHandle = undefined;
  });

  after(async () => {
    server.close();
    try {
      if (worker) worker.shutdown();
      await running;
    } finally {
      await env?.teardown();
    }
  });

  function request(scenario: Scenario, signal?: AbortSignal) {
    return fetch(base + '/api/search-hotels?scenario=' + scenario, { ...options, signal });
  }

  async function search(scenario: Scenario): Promise<SearchResult> {
    const response = await request(scenario);
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    return body as SearchResult;
  }

  it('rejects invalid input before starting a workflow', async () => {
    const response = await fetch(base + '/api/search-hotels', {
      ...options, body: JSON.stringify({ ...query, checkOut: query.checkIn }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /check-out/i);
    assert.equal(lastHandle, undefined);
    assert.equal(calls.length, 0);
  });

  for (const [scenario, supplier] of [['a-cheaper', 'A'], ['b-cheaper', 'B'], ['tie', 'A']] as const) {
    it(scenario + ' → supplier ' + supplier + ' with the lowest hotel in its list', async () => {
      const result = await search(scenario);
      assert.deepEqual(result.best, {
        hotelId: 'new%20delhi-garden', name: 'New Delhi Garden Hotel', price: 100, supplier,
      });
      assert.deepEqual(calls.sort(), ['A1', 'B1']);
    });
  }

  it('uses B when A exhausts its retries', async () => {
    const result = await search('a-fails');
    assert.equal(result.best?.supplier, 'B');
    assert.equal(result.suppliers[0]?.status, 'failed');
    assert.deepEqual(calls.sort(), ['A1', 'A2', 'A3', 'B1']);
  });

  it('fails the workflow and returns HTTP 502 when both suppliers fail', async () => {
    const response = await request('both-fail');
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /both hotel suppliers/i);
    assert.equal((await lastHandle!.describe()).status.name, 'FAILED');
    assert.deepEqual(calls.sort(), ['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
  });

  it('uses B when A has no rooms', async () => {
    const result = await search('a-empty');
    assert.equal(result.best?.supplier, 'B');
    assert.equal(result.suppliers[0]?.status, 'empty');
  });

  it('returns No hotels found when both lists are empty', async () => {
    const result = await search('both-empty');
    assert.equal(result.best, null);
    assert.equal(result.message, 'No hotels found');
  });

  it('cancels the 9s supplier at the 5s deadline and keeps B', async () => {
    const start = performance.now();
    const result = await search('a-slow');
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 4800 && elapsed < 8000, 'Elapsed ' + elapsed + ' ms');
    assert.equal(result.best?.supplier, 'B');
    assert.equal(result.suppliers[0]?.status, 'timeout');
    await eventually(() => aborted.includes('A'));
    assert.deepEqual(calls.sort(), ['A1', 'B1']);
    const history = await lastHandle!.fetchHistory();
    assert.ok(history.events?.some(event => event.activityTaskCancelRequestedEventAttributes));
  });

  it('recovers the cheaper A quote on its third attempt', async () => {
    const result = await search('a-retries');
    assert.equal(result.best?.supplier, 'A');
    assert.equal(result.best?.price, 100);
    assert.deepEqual(calls.sort(), ['A1', 'A2', 'A3', 'B1']);
  });

  it('starts both in parallel and cancels both when the browser disconnects', async () => {
    const controller = new AbortController();
    const pending = request('both-slow', controller.signal);
    await eventually(() => calls.length === 2);
    assert.deepEqual(calls.sort(), ['A1', 'B1']);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await assert.rejects(lastHandle!.result(), error =>
      error instanceof WorkflowFailedError && error.cause instanceof CancelledFailure);
    assert.equal((await lastHandle!.describe()).status.name, 'CANCELLED');
    await eventually(() => aborted.length === 2);
    assert.deepEqual(aborted.sort(), ['A', 'B']);
  });
});
