export interface Search {
  city: string;
  checkIn: string;
  checkOut: string;
}

export interface Hotel {
  hotelId: string;
  name: string;
  price: number; // USD per night
}

export type Supplier = 'A' | 'B';
export type Offer = Hotel & { supplier: Supplier };
export type SupplierResult =
  | { status: 'available'; offer: Offer }
  | { status: 'empty' | 'failed' | 'timeout'; supplier: Supplier };

export interface SearchResult {
  best: Offer | null;
  suppliers: SupplierResult[];
  message?: string;
}

export const scenarioNames = {
  normal: 'Normal prices',
  'a-cheaper': 'Supplier A is cheaper',
  'b-cheaper': 'Supplier B is cheaper',
  tie: 'Equal prices',
  'a-fails': 'Supplier A fails',
  'both-fail': 'Both suppliers fail',
  'a-empty': 'Supplier A has no rooms',
  'both-empty': 'Neither supplier has rooms',
  'a-slow': 'Supplier A takes over 5 seconds',
  'a-retries': 'Supplier A fails twice, then succeeds',
  'both-slow': 'Both are slow (try cancelling)',
} as const;
export type Scenario = keyof typeof scenarioNames;
export type WorkflowInput = Search & { scenario: Scenario };

export function isScenario(value: unknown): value is Scenario {
  return typeof value === 'string' && Object.hasOwn(scenarioNames, value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseSearch(value: unknown): Search | string {
  const { city, checkIn, checkOut } = (value ?? {}) as Partial<Search>;
  if (typeof city !== 'string' || !city.trim() || city.trim().length > 100 || !/\p{L}/u.test(city)) {
    return 'Enter a city name of up to 100 characters.';
  }
  if (!isDate(checkIn) || !isDate(checkOut)) return 'Enter valid check-in and check-out dates.';
  if (checkOut <= checkIn) return 'Check-out must be after check-in.';
  return { city: city.trim().replace(/\s+/gu, ' '), checkIn, checkOut };
}
