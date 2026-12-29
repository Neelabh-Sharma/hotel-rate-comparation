import { once } from 'node:events';
import express from 'express';
import { Worker } from '@temporalio/worker';
import { createApp } from '../server/app';
import { port, startSearch, workerOptions } from '../server/temporal';
import { localTemporal } from './local';

async function demo() {
  const env = await localTemporal();
  const url = 'http://127.0.0.1:' + port;
  const app = createApp(input => startSearch(env.client, input));
  app.use(express.static('dist/web'));
  const server = app.listen(port, '127.0.0.1');
  try {
    await once(server, 'listening');
    const worker = await Worker.create({
      ...workerOptions(env.nativeConnection, url), namespace: env.namespace ?? 'default',
    });
    console.log('Staywise is ready at ' + url + ' (Ctrl+C to stop)');
    await worker.run();
  } finally {
    server.close();
    await env.teardown();
  }
}

demo().catch(error => { console.error(error); process.exitCode = 1; });
