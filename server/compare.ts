import type { Hotel, Offer, SearchResult, Supplier, SupplierResult } from '../shared/contracts';

export function cheapest(supplier: Supplier, hotels: Hotel[]): SupplierResult {
  let best: Hotel | undefined;
  for (const hotel of hotels) {
    if (!best || hotel.price < best.price ||
        (hotel.price === best.price && hotel.hotelId < best.hotelId)) best = hotel;
  }
  return best
    ? { status: 'available', offer: { ...best, supplier } }
    : { status: 'empty', supplier };
}

// null means no supplier could answer. A successful empty response is distinct.
export function compare(suppliers: SupplierResult[]): SearchResult | null {
  let best: Offer | null = null;
  for (const result of suppliers) {
    if (result.status !== 'available') continue;
    const offer = result.offer;
    if (!best || offer.price < best.price ||
        (offer.price === best.price && offer.supplier < best.supplier)) best = offer;
  }
  if (best) return { best, suppliers };
  if (suppliers.some(s => s.status === 'empty')) {
    return { best: null, message: 'No hotels found', suppliers };
  }
  return null;
}
