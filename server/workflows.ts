import {
  ActivityCancellationType, ActivityFailure, ApplicationFailure, CancellationScope,
  isCancellation, proxyActivities, TimeoutFailure,
} from '@temporalio/workflow';
import type { SearchResult, Supplier, SupplierResult, WorkflowInput } from '../shared/contracts';
import type { createActivities } from './activities';
import { cheapest, compare } from './compare';

const { fetchHotels } = proxyActivities<ReturnType<typeof createActivities>>({
  startToCloseTimeout: '6s',
  scheduleToCloseTimeout: '8s',
  heartbeatTimeout: '2s',
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  retry: { maximumAttempts: 3, initialInterval: '200ms', backoffCoefficient: 2 },
});

async function quote(supplier: Supplier, input: WorkflowInput): Promise<SupplierResult> {
  const deadline = new CancellationScope({ cancellable: true, timeout: '5s' });
  try {
    const hotels = await deadline.run(() => fetchHotels(supplier, input));
    if (!deadline.consideredCancelled) return cheapest(supplier, hotels);
    return { status: 'timeout', supplier };
  } catch (error) {
    if (!(error instanceof ActivityFailure) && !isCancellation(error)) throw error;
    const timedOut = deadline.consideredCancelled ||
      (error instanceof ActivityFailure && error.cause instanceof TimeoutFailure);
    return { status: timedOut ? 'timeout' : 'failed', supplier };
  }
}

export async function searchHotels(input: WorkflowInput): Promise<SearchResult> {
  const root = CancellationScope.current();
  const results = await Promise.all([quote('A', input), quote('B', input)]);
  // Both activities have now finished or acknowledged cancellation. Parent cancellation
  // must never be mistaken for two timeouts, even if one side had already returned.
  if (root.consideredCancelled) return root.cancelRequested;
  const result = compare(results);
  if (!result) {
    throw ApplicationFailure.nonRetryable('Both suppliers are unavailable.', 'SuppliersUnavailable');
  }
  return result;
}
