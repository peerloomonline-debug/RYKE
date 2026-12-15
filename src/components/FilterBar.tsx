import { useStore } from '../data/store';
import { RangePreset } from '../lib/time';
import { Options } from './ui';

export function FilterBar() {
  const { data, filters, setFilters, currencies, currency } = useStore();
  return (
    <div className="filters" role="group" aria-label="Account and date filters">
      <select aria-label="Account" value={filters.accountId} onChange={(e) => setFilters({ accountId: e.target.value })}>
        <option value="all">All accounts</option>
        {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency}){a.archived ? ' · archived' : ''}</option>)}
      </select>
      {filters.accountId === 'all' && currencies.length > 1 && (
        <select aria-label="Currency" value={currency} onChange={(e) => setFilters({ currency: e.target.value })}><Options items={Object.fromEntries(currencies.map((c) => [c, c]))} /></select>
      )}
      <select aria-label="Date range" value={filters.preset} onChange={(e) => setFilters({ preset: e.target.value as RangePreset })}>
        <Options items={{ all: 'All time', today: 'Today', week: 'This week', month: 'This month', last30: 'Last 30 days', year: 'This year', custom: 'Custom range' }} />
      </select>
      {filters.preset === 'custom' && (
        <>
          <input type="date" aria-label="From date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilters({ from: e.target.value })} />
          <input type="date" aria-label="To date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilters({ to: e.target.value })} />
        </>
      )}
    </div>
  );
}
