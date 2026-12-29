import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';
import type { Hotel, Supplier, WorkflowInput } from '../shared/contracts';
import { modeFor } from './modes';

function isHotel(value: unknown): value is Hotel {
  const hotel = value as Partial<Hotel> | null;
  return typeof hotel?.hotelId === 'string' && !!hotel.hotelId.trim()
    && typeof hotel.name === 'string' && !!hotel.name.trim()
    && typeof hotel.price === 'number' && Number.isFinite(hotel.price) && hotel.price >= 0;
}

export function createActivities(baseURL: string) {
  return {
    async fetchHotels(supplier: Supplier, input: WorkflowInput): Promise<Hotel[]> {
      const ctx = Context.current();
      const { city, checkIn, checkOut, scenario } = input;
      const url = new URL('/supplier' + supplier + '/hotels', baseURL);
      url.search = new URLSearchParams({ city, checkIn, checkOut, mode: modeFor(scenario, supplier) }).toString();

      // Heartbeats let the server deliver cancellation even while fetch is waiting for headers.
      ctx.heartbeat();
      const pulse = setInterval(() => ctx.heartbeat(), 150);
      try {
        const response = await fetch(url, {
          signal: ctx.cancellationSignal,
          headers: { 'x-supplier-attempt': String(ctx.info.attempt) },
        });
        if (!response.ok) {
          await response.body?.cancel();
          const transient = response.status >= 500 || [408, 429].includes(response.status);
          throw ApplicationFailure.create({
            message: 'Supplier ' + supplier + ' returned HTTP ' + response.status,
            type: 'SupplierHttpError',
            nonRetryable: !transient,
          });
        }
        const hotels: unknown = await response.json();
        if (!Array.isArray(hotels) || !hotels.every(isHotel)) {
          throw ApplicationFailure.nonRetryable('Invalid hotel list', 'InvalidSupplierResponse');
        }
        return hotels;
      } catch (error) {
        // Preserve Temporal's cancellation failure if fetch wrapped the abort.
        ctx.cancellationSignal.throwIfAborted();
        if (error instanceof SyntaxError) {
          throw ApplicationFailure.nonRetryable('Invalid supplier JSON', 'InvalidSupplierResponse');
        }
        throw error;
      } finally {
        clearInterval(pulse);
      }
    },
  };
}
