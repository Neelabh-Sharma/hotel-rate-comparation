import { NativeConnection, Worker } from '@temporalio/worker';
import { address, port, workerOptions } from './temporal';

async function main() {
  const connection = await NativeConnection.connect({ address });
  try {
    const baseURL = process.env.SUPPLIER_BASE_URL || 'http://127.0.0.1:' + port;
    const worker = await Worker.create(workerOptions(connection, baseURL));
    await worker.run();
  } finally {
    await connection.close();
  }
}

main().catch(error => {
  console.error('Worker failed. Check Temporal at ' + address, error);
  process.exitCode = 1;
});
