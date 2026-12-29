import { AlertCircle, BadgeCheck, Check, Hotel, LoaderCircle, SearchX, X } from 'lucide-react';
import type { Search, SearchResult } from '../../shared/contracts';
import { displayDate, nights } from './dates';

export type State =
  | { kind: 'idle' | 'loading' | 'cancelled' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; data: SearchResult };

const statuses = { failed: 'Unavailable', timeout: 'Timed out', empty: 'No rooms' };
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 0 });

interface Props {
  state: State;
  stay: Search;
  cancel: () => void;
  close: () => void;
}

export function Results({ state, stay, cancel, close }: Props) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'loading') {
    return <div className="notice" role="status">
      <LoaderCircle className="spinner" /> Comparing rates in {stay.city}…
      <button className="text-button" onClick={cancel}>Cancel search</button>
    </div>;
  }
  const dismiss = <button aria-label="Dismiss" className="icon-button" onClick={close}><X /></button>;
  if (state.kind === 'error') {
    return <div className="notice error" role="alert"><AlertCircle /> {state.message} {dismiss}</div>;
  }
  if (state.kind === 'cancelled') {
    return <div className="notice" role="status"><Check /> Search cancelled. {dismiss}</div>;
  }
  if (state.kind !== 'result') return null;

  const { best, suppliers } = state.data;
  const count = nights(stay);
  const partial = suppliers.some(s => s.status === 'failed' || s.status === 'timeout');
  if (!best) {
    return <div className="notice" role="status">
      <SearchX />
      <span><strong>No hotels found</strong> in {stay.city}. {partial && 'One supplier was unavailable. '}Try different dates.</span>
      {dismiss}
    </div>;
  }

  return (
    <section className="result" aria-label="Search result">
      <div className="result-header">
        <span className="badge"><BadgeCheck size={18} /> Best available rate</span>
        {dismiss}
      </div>
      <div className="result-summary">
        <div>
          <h2>{best.name}</h2>
          <p>Supplier {best.supplier} · {displayDate(stay.checkIn)} – {displayDate(stay.checkOut)}</p>
        </div>
        <div className="price">
          <strong>{usd.format(best.price)}</strong> / night
          <p>{usd.format(best.price * count)} for {count} {count === 1 ? 'night' : 'nights'}</p>
        </div>
      </div>
      <div className="offers">
        {suppliers.map(s => {
          const supplier = s.status === 'available' ? s.offer.supplier : s.supplier;
          return <span key={supplier} className={supplier === best.supplier ? 'winner' : ''}>
            <Hotel size={17} aria-hidden /> Supplier {supplier}
            <b>{s.status === 'available' ? usd.format(s.offer.price) + ' / night' : statuses[s.status]}</b>
            {supplier === best.supplier && <Check size={17} aria-hidden />}
          </span>;
        })}
      </div>
    </section>
  );
}
