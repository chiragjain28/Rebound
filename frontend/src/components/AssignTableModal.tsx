'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/api';
import { Table } from '../types';
import { 
  X, 
  Search, 
  User, 
  Phone, 
  Play, 
  UserPlus, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Gamepad2,
  Clock,
  Sparkles,
  ArrowRight,
  Users
} from 'lucide-react';

interface CustomerSuggestion {
  id: number;
  name: string;
  firstName: string;
  lastName?: string;
  phone: string;
  createdAt?: string;
}

interface AssignTableModalProps {
  table: Table;
  onClose: () => void;
  onSuccess?: (customer: any, session: any) => void;
}

export const AssignTableModal: React.FC<AssignTableModalProps> = ({
  table,
  onClose,
  onSuccess
}) => {
  const router = useRouter();

  // Search existing customer state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CustomerSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [assigningId, setAssigningId] = useState<number | null>(null);

  // PS4 player count state: 1 (₹80/hr), 2 (₹150/hr), 3 (₹200/hr), 4 (₹200/hr)
  const [playerCount, setPlayerCount] = useState<number>(1);

  // Start Time and Duration / End Time states
  const [startTimePreset, setStartTimePreset] = useState<'now' | '-15m' | '-30m' | '-1h' | 'custom'>('now');
  const [customStartTime, setCustomStartTime] = useState<string>('');
  const [durationPreset, setDurationPreset] = useState<'open' | '30m' | '1h' | '1.5h' | '2h' | 'custom'>('open');
  const [customEndTime, setCustomEndTime] = useState<string>('');

  // New customer form state
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [submittingNew, setSubmittingNew] = useState(false);

  // Error state
  const [error, setError] = useState('');

  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const submittingRef = useRef(false);
  const isBusy = assigningId !== null || submittingNew;

  // Live customer search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const results = await api.get(`/customers/search?q=${encodeURIComponent(q)}`);
        setSearchResults(Array.isArray(results) ? results : []);
      } catch (err) {
        console.error('Customer search failed:', err);
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery]);

  // Dynamic PS4 rate
  const ps4Rate = playerCount === 1 ? 80 : playerCount === 2 ? 150 : 200;

  // Helper to compute ISO start and end timestamps based on user selection
  const computeAssignTimes = () => {
    const now = new Date();
    let start = new Date(now);

    if (startTimePreset === '-15m') {
      start = new Date(now.getTime() - 15 * 60000);
    } else if (startTimePreset === '-30m') {
      start = new Date(now.getTime() - 30 * 60000);
    } else if (startTimePreset === '-1h') {
      start = new Date(now.getTime() - 60 * 60000);
    } else if (startTimePreset === 'custom' && customStartTime) {
      const [hh, mm] = customStartTime.split(':').map(Number);
      if (!isNaN(hh) && !isNaN(mm)) {
        start.setHours(hh, mm, 0, 0);
      }
    }

    let end: Date | null = null;
    let durationMins = 0;
    if (durationPreset === '30m') {
      durationMins = 30;
      end = new Date(start.getTime() + 30 * 60000);
    } else if (durationPreset === '1h') {
      durationMins = 60;
      end = new Date(start.getTime() + 60 * 60000);
    } else if (durationPreset === '1.5h') {
      durationMins = 90;
      end = new Date(start.getTime() + 90 * 60000);
    } else if (durationPreset === '2h') {
      durationMins = 120;
      end = new Date(start.getTime() + 120 * 60000);
    } else if (durationPreset === 'custom' && customEndTime) {
      const [hh, mm] = customEndTime.split(':').map(Number);
      if (!isNaN(hh) && !isNaN(mm)) {
        end = new Date(start);
        end.setHours(hh, mm, 0, 0);
        if (end.getTime() <= start.getTime()) {
          end.setDate(end.getDate() + 1);
        }
        durationMins = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
      }
    }

    return {
      startTimeStr: startTimePreset === 'now' ? undefined : start.toISOString(),
      endTimeStr: end ? end.toISOString() : undefined,
      durationMins
    };
  };

  // Assign to existing customer
  const handleAssignExisting = async (customer: CustomerSuggestion, immediate: boolean = false) => {
    if (submittingRef.current || assigningId !== null || submittingNew) return;
    submittingRef.current = true;
    try {
      setError('');
      setAssigningId(customer.id);
      const times = immediate ? { startTimeStr: undefined, endTimeStr: undefined } : computeAssignTimes();

      const res = await api.post(`/tables/${table.id}/assign`, {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        playerCount: table.gameType === 'PS4' ? playerCount : 1,
        startTime: times.startTimeStr,
        endTime: times.endTimeStr
      });

      if (onSuccess) {
        onSuccess(res.customer, res.session);
      }

      onClose();
      // Redirect to customer's dedicated page
      router.push(`/customers?phone=${encodeURIComponent(res.customer.phone || res.customer.id)}`);
    } catch (err: any) {
      setError(err.message || 'Failed to assign table to customer');
      setAssigningId(null);
      submittingRef.current = false;
    }
  };

  // Assign to new customer
  const handleAssignNew = async (e: React.FormEvent, immediate: boolean = false) => {
    e.preventDefault();
    if (submittingRef.current || assigningId !== null || submittingNew) return;
    setError('');

    const cleanName = newName.trim();
    const cleanPhone = newPhone.trim().replace(/\D/g, '');

    if (!cleanName) {
      setError('Customer name is required');
      return;
    }

    if (cleanPhone.length > 0 && cleanPhone.length !== 10) {
      setError('Please enter a valid 10-digit phone number or leave it blank for a quick walk-in.');
      return;
    }

    submittingRef.current = true;
    try {
      setSubmittingNew(true);
      const times = immediate ? { startTimeStr: undefined, endTimeStr: undefined } : computeAssignTimes();

      const res = await api.post(`/tables/${table.id}/assign`, {
        customerName: cleanName,
        customerPhone: cleanPhone || undefined,
        playerCount: table.gameType === 'PS4' ? playerCount : 1,
        startTime: times.startTimeStr,
        endTime: times.endTimeStr
      });

      if (onSuccess) {
        onSuccess(res.customer, res.session);
      }

      onClose();
      // Redirect to customer's dedicated page
      router.push(`/customers?phone=${encodeURIComponent(res.customer.phone || res.customer.id)}`);
    } catch (err: any) {
      setError(err.message || 'Failed to register customer and start table');
      setSubmittingNew(false);
      submittingRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-xs">
              <Gamepad2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Assign {table.name || (table.gameType === 'PS4' ? `Station ${table.number}` : `Table ${table.number}`)}
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono">
                  {table.gameType} • Available
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Select an existing customer or enter new walk-in details to start game
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-all"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* PS4 Player Count Selection */}
          {table.gameType === 'PS4' && (
            <div className="p-4 rounded-2xl bg-indigo-50/70 border-2 border-indigo-200/90 space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black uppercase tracking-wider text-indigo-950 flex items-center gap-2">
                  <Users className="h-4 w-4 text-indigo-600" />
                  <span>Number of Players</span>
                </label>
                <span className="text-xs font-mono font-black text-indigo-700 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 shadow-2xs">
                  Rate: ₹{ps4Rate}/hr
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[
                  { count: 1, label: '1 Player', rate: '₹80/hr' },
                  { count: 2, label: '2 Players', rate: '₹150/hr' },
                  { count: 3, label: '3 Players', rate: '₹200/hr' },
                  { count: 4, label: '4 Players', rate: '₹200/hr' },
                ].map((p) => {
                  const isSelected = playerCount === p.count;
                  return (
                    <button
                      key={p.count}
                      type="button"
                      onClick={() => setPlayerCount(p.count)}
                      className={`py-2.5 px-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        isSelected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm ring-2 ring-indigo-500/30'
                          : 'bg-white hover:bg-indigo-50/60 text-slate-700 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <span className={`text-xs font-black ${isSelected ? 'text-white' : 'text-slate-900'}`}>
                        {p.label}
                      </span>
                      <span className={`text-[11px] font-mono font-bold mt-0.5 ${isSelected ? 'text-indigo-100' : 'text-indigo-600'}`}>
                        {p.rate}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Game Timing & Duration Section */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 font-mono">
                <Clock className="h-3.5 w-3.5 text-slate-500" />
                <span>Start Time (Defaults to Current Time)</span>
              </label>
              <span className="text-[10px] text-slate-400 font-mono">
                {startTimePreset === 'now' ? 'Start now' : 'Custom start'}
              </span>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {[
                { id: 'now', label: 'Now' },
                { id: '-15m', label: '-15m' },
                { id: '-30m', label: '-30m' },
                { id: '-1h', label: '-1h' },
                { id: 'custom', label: 'Custom' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStartTimePreset(item.id as any)}
                  className={`py-1.5 px-1 rounded-lg text-xs font-bold transition-all border cursor-pointer text-center ${
                    startTimePreset === item.id
                      ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {startTimePreset === 'custom' && (
              <div className="flex items-center gap-2 pt-0.5">
                <span className="text-xs font-semibold text-slate-600">Enter Start Time:</span>
                <input
                  type="time"
                  value={customStartTime}
                  onChange={(e) => setCustomStartTime(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 font-mono">
                  <span>End Time / Duration (Optional)</span>
                </label>
              </div>

              <div className="grid grid-cols-6 gap-1.5">
                {[
                  { id: 'open', label: 'Live' },
                  { id: '30m', label: '30m' },
                  { id: '1h', label: '1h' },
                  { id: '1.5h', label: '1.5h' },
                  { id: '2h', label: '2h' },
                  { id: 'custom', label: 'Custom' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDurationPreset(item.id as any)}
                    className={`py-1.5 px-1 rounded-lg text-xs font-bold transition-all border cursor-pointer text-center ${
                      durationPreset === item.id
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {durationPreset === 'custom' && (
                <div className="flex items-center gap-2 pt-0.5">
                  <span className="text-xs font-semibold text-slate-600">Enter End Time:</span>
                  <input
                    type="time"
                    value={customEndTime}
                    onChange={(e) => setCustomEndTime(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              )}

              {(() => {
                const { durationMins } = computeAssignTimes();
                let rate = table.ratePerHour || (table.gameType === 'PS4' ? ps4Rate : table.gameType === 'MidSnooker' ? 220 : 160);
                if (table.gameType === 'PS4') {
                  rate = ps4Rate;
                }

                if (durationMins > 0) {
                  const estimatedCost = Math.round((durationMins / 60) * rate);
                  return (
                    <div className="p-2 bg-blue-50 rounded-xl border border-blue-200 flex items-center justify-between text-xs text-blue-950 font-mono">
                      <span>Duration: <strong>{durationMins}m</strong></span>
                      <span>Est. Cost: <strong className="text-blue-700">₹{estimatedCost.toFixed(2)}</strong></span>
                    </div>
                  );
                }
                return (
                  <p className="text-[10px] text-slate-400 font-mono">
                    Timer runs live until stopped by staff.
                  </p>
                );
              })()}
            </div>
          </div>

          {/* SECTION 1: Existing / Registered Customer Search */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-slate-500" />
                <span>Existing / Registered Customer</span>
              </label>
              <span className="text-[10px] font-semibold text-slate-400">
                1-click table start
              </span>
            </div>

            <div className="relative">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                id="assign-table-customer-search"
                name="assignCustomerSearch"
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type customer name or phone number..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-9 py-2.5 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all shadow-2xs"
              />
              {searching ? (
                <div className="absolute right-3.5 top-3">
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400" />
                </div>
              ) : searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            {/* Live Search Suggestions Dropdown */}
            {searchQuery.trim().length > 0 && (
              <div className="bg-slate-50 rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs animate-in fade-in max-h-48 overflow-y-auto">
                {searchResults.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">
                    {searching ? 'Searching registered customers...' : `No registered customer found for "${searchQuery}". You can create them below.`}
                  </div>
                ) : (
                  searchResults.map((cust) => (
                    <div
                      key={cust.id}
                      onClick={() => { if (!isBusy) handleAssignExisting(cust); }}
                      className={`p-3 flex items-center justify-between transition-colors group ${
                        isBusy ? 'opacity-60 pointer-events-none' : 'hover:bg-slate-100 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xs group-hover:scale-105 transition-transform">
                          {cust.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                            {cust.name}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                            <Phone className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                            <span>{cust.phone.startsWith('WALK-') ? 'Walk-in (No Phone)' : cust.phone}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAssignExisting(cust, true);
                          }}
                          disabled={isBusy}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-lg transition-all cursor-pointer disabled:opacity-50"
                          title="Start now with live timer"
                        >
                          Start Now
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleAssignExisting(cust, false);
                          }}
                          disabled={isBusy}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold rounded-lg flex items-center gap-1 shadow-2xs group-hover:bg-blue-600 transition-all cursor-pointer disabled:opacity-50"
                        >
                          {assigningId === cust.id ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>Starting...</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3 fill-white" />
                              <span>Start Table</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* DIVIDER: OR NEW CUSTOMER */}
          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200"></div>
            </div>
            <div className="relative flex justify-center text-[10px] uppercase font-bold tracking-wider">
              <span className="bg-white px-3 text-slate-400 font-mono">
                — OR REGISTER / WALK-IN CUSTOMER —
              </span>
            </div>
          </div>

          {/* SECTION 2: New Customer Form */}
          <form onSubmit={(e) => handleAssignNew(e, false)} className="space-y-3.5 bg-slate-50/60 p-4 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-slate-600" />
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                New Customer Details
              </span>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Customer Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="assign-table-new-name"
                name="newCustomerName"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Rahul Sharma"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center justify-between">
                <span>Phone Number</span>
                <span className="text-[10px] text-amber-600 font-bold normal-case">
                  Optional for quick start (NEWCUST ID)
                </span>
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="assign-table-new-phone"
                  name="newCustomerPhone"
                  type="tel"
                  maxLength={10}
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value.replace(/\D/g, ''))}
                  placeholder="10-digit mobile number (leave blank for quick walk-in)"
                  className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 font-mono transition-all"
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Leave blank for quick rush-hour start. Full Cash/UPI payment is required at checkout until registered.
              </p>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isBusy || !newName.trim()}
                onClick={(e) => handleAssignNew(e, true)}
                className="flex-1 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
              >
                <span>Start Now</span>
              </button>
              <button
                type="submit"
                disabled={isBusy || !newName.trim()}
                className="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {submittingNew ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Starting...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-white" />
                    <span>Assign &amp; Start</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
