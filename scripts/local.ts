import { TestWorkflowEnvironment } from '@temporalio/testing';

// A full Temporal dev server on a random local port. Neither tests nor the
// self-contained demo connect to a developer's existing namespace.
export function localTemporal() {
  const path = process.env.TEMPORAL_CLI_PATH;
  return TestWorkflowEnvironment.createLocal({
    server: { executable: path ? { type: 'existing-path', path } : undefined, startupTimeout: '20s' },
  });
}
