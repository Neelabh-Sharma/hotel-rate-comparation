import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight, CircleHelp, History, MapPin, SlidersHorizontal, X } from 'lucide-react';
import { isScenario, parseSearch, scenarioNames, type Scenario, type Search } from '../../shared/contracts';
import { defaultStay, displayDate, today } from './dates';
import { Results, type State } from './Results';
import { SearchForm } from './SearchForm';
import './style.css';

const destinations = [
  ['Paris', 'France', 'paris'],
  ['Tokyo', 'Japan', 'tokyo'],
  ['New York', 'United States', 'new-york'],
  ['Bali', 'Indonesia', 'bali'],
] as const;
const storedKey = 'staywise.recent';

function getRecent(): Search[] {
  try {
    const recent = JSON.parse(localStorage.getItem(storedKey) ?? '[]') as unknown[];
    return recent.map(parseSearch).filter((s): s is Search => typeof s !== 'string').slice(0, 5);
  } catch { return []; }
}

function App() {
  const [stay, setStay] = useState(() => defaultStay());
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [recent, setRecent] = useState(getRecent);
  const [scenario, setScenario] = useState<Scenario>('normal');
  const [panel, setPanel] = useState<'recent' | 'help'>('recent');
  const request = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const busy = state.kind === 'loading';

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    try { localStorage.setItem(storedKey, JSON.stringify(recent)); } catch { /* Private browsing. */ }
  }, [recent]);

  function update(value: Search) {
    setStay(value);
    setState({ kind: 'idle' });
  }

  function cancel() {
    request.current?.abort();
    request.current = null;
    setState({ kind: 'cancelled' });
  }

  function open(panel: 'recent' | 'help') {
    setPanel(panel);
    dialog.current?.showModal();
  }

  async function search(value: Search) {
    if (request.current) return;
    setStay(value);
    const parsed = parseSearch(value);
    if (typeof parsed === 'string' || parsed.checkIn < today()) {
      setState({ kind: 'error', message: typeof parsed === 'string' ? parsed : 'Choose a current or future check-in date.' });
      return;
    }
    setStay(parsed);
    setRecent(old => [parsed, ...old.filter(s => s.city.toLowerCase() !== parsed.city.toLowerCase()
      || s.checkIn !== parsed.checkIn || s.checkOut !== parsed.checkOut)].slice(0, 5));
    const controller = new AbortController();
    request.current = controller;
    setState({ kind: 'loading' });
    requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    const path = '/api/search-hotels' + (scenario === 'normal' ? '' : '?scenario=' + scenario);
    try {
      const response = await fetch(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed), signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setState({ kind: 'error', message: data.error || 'Unable to compare rates. Please try again.' });
      } else {
        setState({ kind: 'result', data });
        requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      }
    } catch {
      if (!controller.signal.aborted) {
        setState({ kind: 'error', message: 'Could not reach the search service. Check your connection and try again.' });
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return <>
    <header className="wrap">
      <a href="./" className="logo"><img src="/mark.svg" alt="" />Staywise</a>
      <nav>
        <button onClick={() => open('recent')} aria-label="Recent searches">
          <History aria-hidden /><span>Recent searches</span>
        </button>
        <button onClick={() => open('help')} aria-label="How it works">
          <CircleHelp aria-hidden /><span>How it works</span>
        </button>
      </nav>
    </header>
    <main>
      <section className="hero">
        <div className="wrap">
          <h1>Better stays,<br /><em>better rates.</em></h1>
          <p>Compare hotel prices from two suppliers in one search.</p>
        </div>
      </section>
      <div className="wrap content">
        <SearchForm stay={stay} update={update} submit={search} busy={busy} />
        {scenario !== 'normal' && <div className="scenario">
          <button disabled={busy} onClick={() => open('help')}><SlidersHorizontal size={16} />{scenarioNames[scenario]}</button>
          <button disabled={busy} aria-label="Reset scenario" onClick={() => { setScenario('normal'); update(stay); }}><X size={16} /></button>
        </div>}
        <div ref={results} className="results" aria-live="polite">
          <Results state={state} stay={stay} cancel={cancel} close={() => update(stay)} />
        </div>
        <section className="popular">
          <h2>Popular destinations</h2>
          <div className="places">
            {destinations.map(([city, country, slug]) =>
              <button key={city} disabled={busy} className="place" onClick={() => search({ ...stay, city })}>
                <img src={'/' + slug + '.webp'} alt="" />
                <span className="location"><strong>{city}</strong>{country}</span>
                <span className="go"><ArrowUpRight size={20} aria-hidden /></span>
              </button>
            )}
          </div>
        </section>
      </div>
    </main>
    <footer className="wrap">
      <span>Staywise · Demo rates in USD per night</span>
      <button className="text-button" onClick={() => open('help')}><SlidersHorizontal size={16} /> Test scenarios</button>
    </footer>
    <dialog ref={dialog} aria-labelledby="panel-title"
      onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="panel">
        <div className="panel-heading">
          <h2 id="panel-title">{panel === 'recent' ? 'Recent searches' : 'How it works'}</h2>
          <button className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        {panel === 'recent' ? <>
          {!recent.length && <p>Your last five searches on this device will appear here.</p>}
          {recent.map((item, i) => <button key={i} className="past" disabled={busy} onClick={() => {
            dialog.current?.close();
            if (item.checkIn < today()) update(defaultStay(item.city));
            else search(item);
          }}>
            <MapPin size={20} />
            <span><strong>{item.city}</strong>
              {item.checkIn < today() ? 'Choose new dates' : displayDate(item.checkIn) + ' – ' + displayDate(item.checkOut)}
            </span>
            <ArrowUpRight size={19} />
          </button>)}
          {!!recent.length && <button className="text-button clear" onClick={() => setRecent([])}>Clear history</button>}
        </> : <>
          <p>Enter a city and dates, or choose a destination to search with the displayed dates.</p>
          <p>Staywise checks two mock suppliers at the same time. Each gets five seconds and up to three attempts. If prices match, Supplier A wins.</p>
          <p>Prices are simulated nightly rates in US dollars. No bookings or payments are made.</p>
          <label className="selector">Test scenario
            <select disabled={busy} value={scenario} onChange={e => {
              if (isScenario(e.target.value)) { setScenario(e.target.value); update(stay); }
            }}>
              {Object.entries(scenarioNames).map(([key, description]) =>
                <option key={key} value={key}>{description}</option>)}
            </select>
          </label>
          <button className="primary done" onClick={() => dialog.current?.close()}>Done</button>
        </>}
      </div>
    </dialog>
  </>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
