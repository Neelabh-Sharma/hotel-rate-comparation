import { Router } from 'express';
import { setTimeout as delay } from 'node:timers/promises';
import { parseSearch, type Hotel, type Search, type Supplier } from '../shared/contracts';
import { modes, type Mode } from './modes';

function seed(query: Search) {
  const key = query.city.toLowerCase() + query.checkIn + query.checkOut;
  return [...key].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 0);
}

export function inventory(query: Search, supplier: Supplier, mode: Mode): Hotel[] {
  if (mode === 'empty') return [];
  const n = seed(query);
  const regular = 85 + n % 95 + ((n % 2 === 0) === (supplier === 'A') ? 0 : 12 + n % 17);
  const price = mode === 'high' ? 150 : mode === 'low' || mode === 'flaky' ? 100 : regular;
  const city = query.city;
  const prefix = encodeURIComponent(city.toLowerCase());
  return [
    { hotelId: prefix + '-grand', name: 'The Grand ' + city, price: price + 48 },
    { hotelId: prefix + '-garden', name: city + ' Garden Hotel', price },
    { hotelId: prefix + '-house', name: 'Meridian House, ' + city, price: price + 20 },
  ];
}

export function supplierRoutes() {
  const router = Router();
  for (const supplier of ['A', 'B'] as const) {
    router.get('/supplier' + supplier + '/hotels', async (req, res) => {
      const query = parseSearch(req.query);
      if (typeof query === 'string') return res.status(400).json({ error: query });
      const mode = modes.find(m => m === (req.query.mode ?? 'normal'));
      if (!mode) return res.status(400).json({ error: 'Unknown supplier mode.' });
      // The Temporal attempt number isolates retries across concurrent requests.
      const attempt = Number(req.get('x-supplier-attempt') ?? 1);
      const slow = mode === 'slow';
      const fails = mode === 'fail' || (mode === 'flaky' && attempt < 3);
      const ms = slow ? 9_000 : mode === 'normal'
        ? (supplier === 'A' ? 400 : 650) + seed(query) % 250
        : 100;

      const controller = new AbortController();
      res.once('close', () => controller.abort());
      try {
        await delay(ms, undefined, { signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted) return;
        throw error;
      }
      if (fails) return res.status(503).json({ error: 'Supplier unavailable' });
      return res.json(inventory(query, supplier, mode));
    });
  }
  return router;
}
