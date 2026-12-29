import express, { type ErrorRequestHandler } from 'express';
import { WorkflowFailedError } from '@temporalio/client';
import { ApplicationFailure, CancelledFailure, TimeoutFailure } from '@temporalio/common';
import { isScenario, parseSearch, type SearchResult, type WorkflowInput } from '../shared/contracts';
import { supplierRoutes } from './suppliers';

export interface SearchHandle {
  result(): Promise<SearchResult>;
  cancel(): Promise<unknown>;
}

export function createApp(start: (input: WorkflowInput) => Promise<SearchHandle>) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8kb' }));
  app.use(supplierRoutes());

  app.post('/api/search-hotels', async (req, res) => {
    const input = parseSearch(req.body);
    if (typeof input === 'string') return res.status(400).json({ error: input });
    const scenario = req.query.scenario ?? 'normal';
    if (!isScenario(scenario)) return res.status(400).json({ error: 'Unknown search scenario.' });

    // Register before awaiting Temporal. The browser can disconnect while start is in flight.
    const pending = start({ ...input, scenario });
    res.once('close', () => {
      if (!res.writableEnded) {
        void pending.then(handle => handle.cancel()).catch(error => console.error('Cancel failed', error));
      }
    });
    try {
      const handle = await pending;
      const result = await handle.result();
      if (!res.destroyed) res.json(result);
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof WorkflowFailedError) {
        const cause = error.cause;
        if (cause instanceof ApplicationFailure && cause.type === 'SuppliersUnavailable') {
          return res.status(502).json({ error: 'Both hotel suppliers are unavailable. Please try again.' });
        }
        if (cause instanceof TimeoutFailure) {
          return res.status(504).json({ error: 'The search timed out. Please try again.' });
        }
        if (cause instanceof CancelledFailure) return res.status(409).json({ error: 'Search cancelled.' });
      }
      console.error('Workflow error', error);
      res.status(503).json({ error: 'The hotel search service is unavailable. Please try again.' });
    }
  });

  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large.' });
    console.error(error);
    res.status(500).json({ error: 'Unable to process this request.' });
  };
  app.use(errors);
  return app;
}
