import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, Phone, Search, UserPlus, X } from 'lucide-react';
import { Branch, Customer, RestaurantState } from '../types/restaurant';
import { formatMoney, normalizeMobile } from '../utils/format';

interface ReservationsCrmViewProps {
  mode: 'reservations' | 'customers';
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
}

export const ReservationsCrmView: React.FC<ReservationsCrmViewProps> = ({
  mode,
  state,
  branch,
  onMutate,
}) => {
  const [custName, setCustName] = useState('');
  const [phone, setPhone] = useState('');
  const [resPhoneSuggestOpen, setResPhoneSuggestOpen] = useState(false);
  const resPhoneRef = useRef<HTMLDivElement | null>(null);
  const [tableId, setTableId] = useState('');
  const [guests, setGuests] = useState(4);
  const [timeSlot, setTimeSlot] = useState('08:30 PM Tonight');
  const [advance, setAdvance] = useState('500');

  // CRM Mobile Search & Quick Save state
  const [crmQuery, setCrmQuery] = useState('');
  const [crmNewName, setCrmNewName] = useState('');
  const [crmNewEmail, setCrmNewEmail] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [crmFeedback, setCrmFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!resPhoneSuggestOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (resPhoneRef.current && !resPhoneRef.current.contains(e.target as Node)) {
        setResPhoneSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [resPhoneSuggestOpen]);

  const availableTables = state.tables.filter(
    (t) => t.branch_id === branch.id && t.status === 'available'
  );

  const crmNorm = normalizeMobile(crmQuery);
  const crmRawDigits = crmQuery.replace(/\D/g, '');
  const crmLower = crmQuery.trim().toLowerCase();

  const filteredCustomers = useMemo(() => {
    if (!crmLower) return state.customers;
    return state.customers.filter((c) => {
      const cNorm = normalizeMobile(c.phone);
      const cDigits = c.phone.replace(/\D/g, '');
      return (
        (crmNorm.length > 0 && cNorm.includes(crmNorm)) ||
        (crmRawDigits.length > 0 && cDigits.includes(crmRawDigits)) ||
        c.name.toLowerCase().includes(crmLower) ||
        c.email.toLowerCase().includes(crmLower)
      );
    });
  }, [state.customers, crmLower, crmNorm, crmRawDigits]);

  const crmExactPhoneMatch = useMemo(() => {
    if (crmNorm.length < 6) return null;
    return state.customers.find((c) => normalizeMobile(c.phone) === crmNorm) || null;
  }, [state.customers, crmNorm]);

  const isCrmNewMobile = crmNorm.length >= 6 && !crmExactPhoneMatch;

  const resPhoneNorm = normalizeMobile(phone);
  const resPhoneDigits = phone.replace(/\D/g, '');
  const resSuggestedCustomers = useMemo(() => {
    const q = phone.trim().toLowerCase();
    if (!q) return state.customers.slice(0, 5);
    return state.customers.filter((c) => {
      const cNorm = normalizeMobile(c.phone);
      const cDigits = c.phone.replace(/\D/g, '');
      return (
        (resPhoneNorm.length > 0 && cNorm.includes(resPhoneNorm)) ||
        (resPhoneDigits.length > 0 && cDigits.includes(resPhoneDigits)) ||
        c.name.toLowerCase().includes(q)
      );
    });
  }, [state.customers, phone, resPhoneNorm, resPhoneDigits]);

  const handleSaveCrmCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCrmNewMobile || savingCustomer) return;
    setSavingCustomer(true);
    setCrmFeedback(null);
    try {
      const saved = (await onMutate('/api/customers', 'POST', {
        branch_id: branch.id,
        phone: crmQuery.trim(),
        name: crmNewName.trim() || undefined,
        email: crmNewEmail.trim() || undefined,
      })) as Customer;
      setCrmQuery('');
      setCrmNewName('');
      setCrmNewEmail('');
      setCrmFeedback(`Saved customer: ${saved.name} (${saved.phone})`);
    } catch (err) {
      setCrmFeedback(err instanceof Error ? err.message : 'Failed to save customer');
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim() || !phone.trim()) return;
    await onMutate('/api/reservations', 'POST', {
      branch_id: branch.id,
      customer_name: custName.trim(),
      phone: phone.trim(),
      table_id: tableId || null,
      guests,
      reserved_at: timeSlot,
      advance_amount: Number(advance) || 0,
    });
    setCustName('');
    setPhone('');
    setResPhoneSuggestOpen(false);
  };

  if (mode === 'customers') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">CRM &amp; Loyalty Directory</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Search by mobile number for instant suggestions, or save a new mobile number directly.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={crmQuery}
                onChange={(e) => {
                  setCrmQuery(e.target.value);
                  setCrmFeedback(null);
                }}
                placeholder="Search mobile # or name..."
                className="w-full pl-9 pr-7 py-1.5 text-xs border border-slate-200 rounded-md"
              />
              {crmQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setCrmQuery('');
                    setCrmNewName('');
                    setCrmNewEmail('');
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
              {filteredCustomers.length} / {state.customers.length} guests
            </span>
          </div>
        </div>

        {crmFeedback && (
          <div className="px-5 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 font-medium">
            {crmFeedback}
          </div>
        )}

        {isCrmNewMobile && (
          <form
            onSubmit={handleSaveCrmCustomer}
            className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2.5 text-xs"
          >
            <span className="font-medium text-slate-700">
              New mobile number <span className="font-mono font-semibold">{crmQuery.trim()}</span>:
            </span>
            <input
              type="text"
              value={crmNewName}
              onChange={(e) => setCrmNewName(e.target.value)}
              placeholder="Customer name (optional)"
              className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white w-48"
            />
            <input
              type="email"
              value={crmNewEmail}
              onChange={(e) => setCrmNewEmail(e.target.value)}
              placeholder="Email (optional)"
              className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white w-48"
            />
            <button
              type="submit"
              disabled={savingCustomer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {savingCustomer ? 'Saving...' : 'Save New Customer'}
            </button>
          </form>
        )}

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
              <th className="text-left px-4 py-3 font-medium">Customer</th>
              <th className="text-left px-4 py-3 font-medium">Phone / Email</th>
              <th className="text-left px-4 py-3 font-medium">Tier</th>
              <th className="text-right px-4 py-3 font-medium">Loyalty Points</th>
              <th className="text-right px-4 py-3 font-medium">Orders</th>
              <th className="text-right px-4 py-3 font-medium">Lifetime Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredCustomers.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                  No existing customers match &ldquo;{crmQuery}&rdquo;.
                  {!isCrmNewMobile && ' Type at least 6 mobile digits to save as a new customer.'}
                </td>
              </tr>
            ) : (
              filteredCustomers.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div className="font-mono">{c.phone}</div>
                    {c.email && <div className="text-slate-400">{c.email}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                    {c.membership_level}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                    {c.loyalty_points.toLocaleString()} pts
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                    {c.total_orders}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    {formatMoney(c.lifetime_value, branch.currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Table Reservations &amp; Walk-In Queue
          </h2>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
              <th className="text-left px-4 py-3 font-medium">Guest</th>
              <th className="text-left px-4 py-3 font-medium">Time / Floor</th>
              <th className="text-left px-4 py-3 font-medium">Table</th>
              <th className="text-right px-4 py-3 font-medium">Advance</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-right px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {state.reservations.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{r.customer_name}</div>
                  <div className="text-xs font-mono text-slate-500">
                    {r.phone} · {r.guests} guests
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <div className="font-medium text-slate-800">{r.reserved_at}</div>
                  <div>{r.floor_name}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                  {r.table_number || 'Waitlist'}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                  {formatMoney(r.advance_amount, branch.currency)}
                </td>
                <td className="px-4 py-3 text-xs font-semibold uppercase text-slate-700">
                  {r.status.replace('_', ' ')}
                </td>
                <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                  {(r.status === 'confirmed' || r.status === 'waiting') && (
                    <>
                      <button
                        onClick={() =>
                          onMutate(`/api/reservations/${r.id}`, 'PATCH', { status: 'seated' })
                        }
                        className="px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded cursor-pointer"
                      >
                        Seat
                      </button>
                      <button
                        onClick={() =>
                          onMutate(`/api/reservations/${r.id}`, 'PATCH', { status: 'no_show' })
                        }
                        className="px-2 py-1 text-xs font-medium border border-slate-200 text-slate-600 rounded cursor-pointer"
                      >
                        No-Show
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form
        onSubmit={handleBook}
        className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <CalendarPlus className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900">New Table Reservation</h3>
        </div>
        <div ref={resPhoneRef} className="relative">
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Mobile Number (Auto-Suggest / Auto-Save)
          </label>
          <div className="relative">
            <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={phone}
              onFocus={() => setResPhoneSuggestOpen(true)}
              onChange={(e) => {
                setPhone(e.target.value);
                setResPhoneSuggestOpen(true);
              }}
              placeholder="+880 17..."
              className="w-full pl-9 pr-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
              required
            />
          </div>
          {resPhoneSuggestOpen && resSuggestedCustomers.length > 0 && (
            <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-30 max-h-48 overflow-y-auto divide-y divide-slate-100">
              {resSuggestedCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setPhone(c.phone);
                    setCustName(c.name);
                    setResPhoneSuggestOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{c.phone}</div>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {c.membership_level}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Guest Name</label>
          <input
            value={custName}
            onChange={(e) => setCustName(e.target.value)}
            placeholder="Full name"
            className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
            required
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Guests</label>
            <input
              type="number"
              min="1"
              value={guests}
              onChange={(e) => setGuests(Number(e.target.value))}
              className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Advance ({branch.currency})
            </label>
            <input
              type="number"
              min="0"
              value={advance}
              onChange={(e) => setAdvance(e.target.value)}
              className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Assign Table</label>
          <select
            value={tableId}
            onChange={(e) => setTableId(e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
          >
            <option value="">Add to Walk-in Waiting List</option>
            {availableTables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.number} ({t.capacity} seats)
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Date &amp; Time</label>
          <input
            value={timeSlot}
            onChange={(e) => setTimeSlot(e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
          />
        </div>
        <button
          type="submit"
          className="w-full py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
        >
          Confirm Booking
        </button>
      </form>
    </div>
  );
};
