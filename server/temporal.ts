import { randomUUID } from 'node:crypto';
import type { Client } from '@temporalio/client';
import type { NativeConnection, WorkerOptions } from '@temporalio/worker';
import type { WorkflowInput } from '../shared/contracts';
import type { searchHotels } from './workflows';
import { createActivities } from './activities';

export const address = process.env.TEMPORAL_ADDRESS || '127.0.0.1:7233';
export const namespace = process.env.TEMPORAL_NAMESPACE || 'default';
export const taskQueue = process.env.TEMPORAL_TASK_QUEUE || 'hotel-rate-search';
export const port = Number(process.env.PORT || 3000);

export function startSearch(client: Client, input: WorkflowInput) {
  return client.workflow.start<typeof searchHotels>('searchHotels', {
    workflowId: 'hotel-' + randomUUID(),
    args: [input],
    taskQueue,
    workflowExecutionTimeout: '15s',
  });
}

export function workerOptions(connection: NativeConnection, baseURL: string): WorkerOptions {
  return {
    connection, namespace, taskQueue,
    workflowsPath: require.resolve('./workflows'),
    activities: createActivities(baseURL),
    maxHeartbeatThrottleInterval: '200ms',
  };
}
