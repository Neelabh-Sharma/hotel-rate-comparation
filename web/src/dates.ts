import type { Search } from '../../shared/contracts';

export function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
}

export function plusDays(day: string, count: number) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function displayDate(day: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(day));
}

export function nights(stay: Search) {
  return (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
}

export function defaultStay(city = ''): Search {
  const start = plusDays(today(), 1);
  return { city, checkIn: start, checkOut: plusDays(start, 3) };
}
