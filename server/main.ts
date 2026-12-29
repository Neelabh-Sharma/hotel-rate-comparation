import path from 'node:path';
import express from 'express';
import { Client, Connection } from '@temporalio/client';
import { createApp } from './app';
import { address, namespace, port, startSearch } from './temporal';

async function main() {
  const connection = await Connection.connect({ address });
  const client = new Client({ connection, namespace });
  const app = createApp(input => startSearch(client, input));
  app.use(express.static(path.resolve('dist/web')));
  const server = app.listen(port, '127.0.0.1', () => {
    console.log('Search API and suppliers listening on http://127.0.0.1:' + port);
  });
  function stop() {
    server.close(() => void connection.close());
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

main().catch(error => {
  console.error('Could not start API. Check Temporal at ' + address, error);
  process.exitCode = 1;
});
