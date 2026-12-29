import { CalendarDays, ChevronDown, LoaderCircle, MapPin, Search as SearchIcon } from 'lucide-react';
import type { Search } from '../../shared/contracts';
import { displayDate, plusDays, today } from './dates';

interface DateFieldProps {
  label: string;
  value: string;
  min: string;
  onChange: (value: string) => void;
}

function DateField({ label, value, min, onChange }: DateFieldProps) {
  return (
    <label className="field date-field">
      <CalendarDays className="field-icon" aria-hidden />
      <span className="field-text">
        <span className="label">{label}</span>
        <span className="date-text" aria-hidden>
          {value ? displayDate(value) : 'Add date'} <ChevronDown size={15} />
        </span>
      </span>
      <input
        type="date" aria-label={label} required value={value} min={min} max={label === 'Check-in' ? '9999-12-30' : '9999-12-31'}
        onChange={e => {
          const { value, max } = e.target;
          if (!value || (value.length === 10 && value <= max)) onChange(value);
        }}
        onClick={e => {
          try { e.currentTarget.showPicker?.(); } catch { /* Use the browser's native control. */ }
        }}
      />
    </label>
  );
}

interface Props {
  stay: Search;
  busy: boolean;
  update: (stay: Search) => void;
  submit: (stay: Search) => void;
}

export function SearchForm({ stay, busy, update, submit }: Props) {
  return (
    <form onSubmit={event => { event.preventDefault(); submit(stay); }}>
      <fieldset className="search-bar" disabled={busy}>
        <label className="field city-field">
          <MapPin className="field-icon" aria-hidden />
          <span className="field-text">
            <span className="label">City</span>
            <input
              name="city" type="text" required maxLength={100} value={stay.city}
              placeholder="Where are you going?" autoComplete="off"
              onChange={e => update({ ...stay, city: e.target.value })}
            />
          </span>
        </label>
        <DateField
          label="Check-in" value={stay.checkIn} min={today()}
          onChange={checkIn => {
            const changeEnd = checkIn && checkIn >= stay.checkOut;
            update({ ...stay, checkIn, checkOut: changeEnd ? plusDays(checkIn, 1) : stay.checkOut });
          }}
        />
        <DateField label="Check-out" value={stay.checkOut}
          min={stay.checkIn ? plusDays(stay.checkIn, 1) : today()}
          onChange={checkOut => update({ ...stay, checkOut })}
        />
        <button className="primary search-button" type="submit">
          {busy ? <LoaderCircle className="spinner" aria-hidden /> : <SearchIcon aria-hidden />}
          {busy ? 'Searching…' : 'Search hotels'}
        </button>
      </fieldset>
    </form>
  );
}
