'use client';

import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { useWebSocket } from '../../hooks/useWebSocket';
import { api } from '../../lib/api';
import { Table, TableBooking } from '../../types';
import { BookTableModal } from '../../components/BookTableModal';
import { QuickSaleModal } from '../../components/QuickSaleModal';
import { RegisterCustomerModal } from '../../components/RegisterCustomerModal';
import { AssignTableModal } from '../../components/AssignTableModal';
import { AddOrderModal } from '../../components/AddOrderModal';
import { CustomerAddTableModal } from '../../components/CustomerAddTableModal';
import { VisitPaymentCloseModal } from '../../components/VisitPaymentCloseModal';
import {
  Pencil,
  Trash2,
  Calendar, 
  RefreshCw,
  X,
  Gamepad2,
  Search,
  Sparkles,
  User,
  UserPlus,
  ArrowRight,
  Eye,
  Clock,
  Coffee,
  CheckCircle2,
  StopCircle,
  Phone,
  Activity,
  Layers,
  CircleDot,
  AlertCircle,
  Plus,
  CreditCard,
  ChevronLeft,
  ChevronRight,
  History
} from 'lucide-react';

interface FloorHistoryEvent {
  id: string;
  category: 'payment' | 'order' | 'table_start' | 'table_stop' | 'credit';
  title: string;
  headline: string;
  detail: string;
  amount?: number;
  outstanding?: number;
  customerName?: string;
  customerPhone?: string;
  timestamp: string;
}

interface FloorHistoryResponse {
  date: string;
  summary: {
    totalEvents: number;
    totalCollectedToday: number;
    tablesStartedToday: number;
    ordersToday: number;
    paymentsToday: number;
  };
  events: FloorHistoryEvent[];
}

interface ActivePlayInfo {
  id: number;
  visitId: string;
  tableId: number | null;
  gameType: string;
  playerCount?: number;
  stationName: string;
  tableNumber?: number;
  startTime: string;
  durationStr: string;
  elapsedMinutes: number;
  runningCost: number;
  ratePerHour: number;
  customerName: string;
  customerPhone: string;
  customerId?: number;
  currentCreditDue: number;
  ordersCount: number;
  orders: any[];
}

interface ActiveTableSummary {
  id: number;
  stationName: string;
  startTime: string;
}

interface ActiveVisitInfo {
  id: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  advanceBalance: number;
  previousCreditDue: number;
  netTotal?: number;
  startTime: string;
  lastActivityAt: string;
  lastActivityMs: number;
  totalBill: number;
  paidAmount: number;
  balanceDue: number;
  activeTables?: ActiveTableSummary[];
  activeTablesCount: number;
  tablesCount: number;
  ordersCount: number;
}

function formatShortTime(isoDate: string): string {
  if (!isoDate) return '';
  return new Date(isoDate).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatRelativeActivity(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function DashboardPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  // Core component states
  const [tables, setTables] = useState<Table[]>([]);
  const [activePlays, setActivePlays] = useState<ActivePlayInfo[]>([]);
  const [activeVisits, setActiveVisits] = useState<ActiveVisitInfo[]>([]);
  const [allActiveVisits, setAllActiveVisits] = useState<ActiveVisitInfo[]>([]);
  const [activeVisitsCount, setActiveVisitsCount] = useState<number>(0);
  const [bookings, setBookings] = useState<TableBooking[]>([]);
  const activeVisitsScrollRef = useRef<HTMLDivElement>(null);

  // Group floor tables by Game Type so multiple tables (e.g. MidSnooker 1, MidSnooker 2)
  // appear neatly organized within a single unified Game Type card.
  const gameGroups = useMemo(() => {
    const preferredOrder = ['Pool', 'MidSnooker', 'PS4'];
    const groupsMap = new Map<string, {
      gameType: string;
      ratePerHour: number;
      tables: Table[];
    }>();

    tables.forEach((t) => {
      const key = t.gameType || 'Other';
      if (!groupsMap.has(key)) {
        const defaultRate = key === 'MidSnooker' ? 220 : key === 'PS4' ? 80 : 160;
        groupsMap.set(key, {
          gameType: key,
          ratePerHour: t.ratePerHour || defaultRate,
          tables: []
        });
      }
      groupsMap.get(key)!.tables.push(t);
    });

    // Sort tables within each group by table number ascending
    groupsMap.forEach(group => {
      group.tables.sort((a, b) => a.number - b.number);
    });

    // Return groups ordered by preferred lounge order
    return Array.from(groupsMap.values()).sort((a, b) => {
      const idxA = preferredOrder.indexOf(a.gameType);
      const idxB = preferredOrder.indexOf(b.gameType);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.gameType.localeCompare(b.gameType);
    });
  }, [tables]);

  // Modals state
  const [showBookTable, setShowBookTable] = useState(false);
  const [showQuickSale, setShowQuickSale] = useState(false);
  const [showRegisterCustomer, setShowRegisterCustomer] = useState(false);
  const [showFloorHistory, setShowFloorHistory] = useState(false);
  const [floorHistory, setFloorHistory] = useState<FloorHistoryResponse | null>(null);
  const [loadingFloorHistory, setLoadingFloorHistory] = useState(false);
  const [floorHistoryError, setFloorHistoryError] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'payment' | 'order' | 'table' | 'credit'>('all');

  const loadFloorHistory = async () => {
    try {
      setLoadingFloorHistory(true);
      setFloorHistoryError('');
      const data: FloorHistoryResponse = await api.get('/dashboard/floor-history');
      setFloorHistory(data);
    } catch (err: any) {
      setFloorHistoryError(err.message || 'Failed to load floor history');
    } finally {
      setLoadingFloorHistory(false);
    }
  };

  const openFloorHistoryModal = () => {
    setShowFloorHistory(true);
    loadFloorHistory();
  };
  const [selectedAssignTable, setSelectedAssignTable] = useState<Table | null>(null);
  const [orderVisitId, setOrderVisitId] = useState<string | null>(null);
  const [tableTargetVisit, setTableTargetVisit] = useState<ActiveVisitInfo | null>(null);
  const [payTargetVisit, setPayTargetVisit] = useState<ActiveVisitInfo | null>(null);
  const [showAllActiveVisitsModal, setShowAllActiveVisitsModal] = useState(false);
  const [endingPlayId, setEndingPlayId] = useState<number | null>(null);
  const [editingTable, setEditingTable] = useState<Table | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameRate, setRenameRate] = useState('');
  const [renameLoading, setRenameLoading] = useState(false);
  const [renameError, setRenameError] = useState('');

  // Search state
  const [globalSearch, setGlobalSearch] = useState('');
  const [customerSearchResults, setCustomerSearchResults] = useState<any[]>([]);
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);
  const globalSearchRef = useRef<HTMLInputElement>(null);

  // Live customer search
  useEffect(() => {
    const q = globalSearch.trim();
    if (!q) {
      setCustomerSearchResults([]);
      setIsSearchingCustomers(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        setIsSearchingCustomers(true);
        const res = await api.get(`/customers?search=${encodeURIComponent(q)}`);
        setCustomerSearchResults(Array.isArray(res) ? res : []);
      } catch (err) {
        console.error('Customer search error:', err);
      } finally {
        setIsSearchingCustomers(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [globalSearch]);

  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Purge any legacy browser session cache on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('rebound_dashboard_cache');
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !token) {
      router.push('/login');
    }
  }, [token, authLoading, router]);

  const fetchData = async () => {
    if (!token) return;
    try {
      setLoadingData(true);
      const dashboard = await api.get('/dashboard');

      setLoadError(null);
      setTables(dashboard.tables || []);
      setActivePlays(dashboard.activePlays || []);
      setActiveVisits(dashboard.activeVisits || []);
      setAllActiveVisits(dashboard.allActiveVisits || dashboard.activeVisits || []);
      setActiveVisitsCount(dashboard.activeVisitsCount ?? (dashboard.activeVisits?.length || 0));
      setBookings(dashboard.bookings || []);
    } catch (e: any) {
      console.error('Failed to load dashboard data:', e);
      setLoadError(e?.message || 'Unable to connect to the server or database. Please check that backend and PostgreSQL are running.');
    } finally {
      setLoadingData(false);
    }
  };

  const fetchDataTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const fetchDataDebounced = () => {
    if (fetchDataTimeoutRef.current) {
      clearTimeout(fetchDataTimeoutRef.current);
    }
    fetchDataTimeoutRef.current = setTimeout(() => {
      fetchData();
    }, 300);
  };

  useEffect(() => {
    fetchData();
    // Auto-refresh timer every 30 seconds for live table elapsed time
    const interval = setInterval(() => {
      fetchData();
    }, 30000);

    return () => {
      clearInterval(interval);
      if (fetchDataTimeoutRef.current) {
        clearTimeout(fetchDataTimeoutRef.current);
      }
    };
  }, [token]);

  useWebSocket(() => {
    fetchDataDebounced();
  });

  const handleDeleteBooking = async (id: number) => {
    try {
      await api.delete(`/bookings/${id}`);
      fetchData();
    } catch (err: any) {
      alert(err.message || 'Failed to delete booking');
    }
  };

  const handleStartRenameTable = (table: Table) => {
    if (table.status === 'occupied') {
      alert(`Cannot modify "${table.name || `${table.gameType} Table ${table.number}`}" while a game is actively running on it.`);
      return;
    }
    setEditingTable(table);
    const defaultLabel = table.gameType === 'PS4' ? `Station ${table.number}` : `Table ${table.number}`;
    setRenameValue(table.name || defaultLabel);
    const defaultRate = table.gameType === 'MidSnooker' ? 220 : table.gameType === 'PS4' ? 80 : 160;
    setRenameRate(table.ratePerHour ? String(table.ratePerHour) : String(defaultRate));
    setRenameError('');
  };

  const handleSaveRenameTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTable) return;
    setRenameLoading(true);
    setRenameError('');
    try {
      const trimmed = renameValue.trim();
      const parsedRate = renameRate ? parseFloat(renameRate) : null;
      await api.patch(`/tables/${editingTable.id}`, {
        name: trimmed,
        ratePerHour: parsedRate
      });
      setEditingTable(null);
      fetchData();
    } catch (err: any) {
      setRenameError(err.message || 'Failed to update table');
    } finally {
      setRenameLoading(false);
    }
  };

  const handleDeleteTable = async (table: Table) => {
    const displayName = table.name || (table.gameType === 'PS4' ? `Station ${table.number}` : `Table ${table.number}`);
    if (!confirm(`Are you sure you want to permanently delete "${displayName}" (${table.gameType}) from the database?`)) {
      return;
    }
    try {
      await api.delete(`/tables/${table.id}`);
      fetchData();
    } catch (err: any) {
      alert(err.message || 'Failed to delete table');
    }
  };

  const handleEndTablePlay = async (play: ActivePlayInfo) => {
    if (!confirm(`Finish game for ${play.customerName} on ${play.stationName}?`)) {
      return;
    }
    try {
      setEndingPlayId(play.id);
      await api.post(`/visits/${play.visitId}/table/end`, {
        tablePlayId: play.id,
        endTime: new Date().toISOString()
      });
      fetchData();
      // Redirect directly to customer's account page to complete payment
      router.push(`/customers?phone=${encodeURIComponent(play.customerPhone || play.customerName)}`);
    } catch (err: any) {
      alert(err.message || 'Failed to end table play');
    } finally {
      setEndingPlayId(null);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-slate-700"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16 font-sans">

      {/* Bookings Marquee Banner */}
      {bookings.length > 0 && (
        <div className="w-full bg-rose-50 text-rose-900 overflow-hidden relative shadow-xs border-b border-rose-200 group/marquee">
          <div className="absolute left-0 top-0 bottom-0 bg-rose-100 text-rose-900 font-bold text-[11px] tracking-wider uppercase px-4 flex items-center border-r border-rose-200 z-10 font-display">
            <Calendar className="h-3.5 w-3.5 mr-1.5 text-rose-600" />
            Upcoming Bookings
          </div>
          <style>{`
            @keyframes marquee-scroll {
              0% { transform: translateX(100vw); }
              100% { transform: translateX(-100%); }
            }
            .animate-marquee-scroll {
              animation: marquee-scroll 16s linear infinite;
              white-space: nowrap;
              will-change: transform;
            }
            .group\\/marquee:hover .animate-marquee-scroll {
              animation-play-state: paused;
            }
          `}</style>
          <div className="animate-marquee-scroll py-2 inline-flex items-center gap-14 pr-14">
            {bookings.map(b => (
              <span key={b.id} className="inline-flex items-center gap-2">
                <span className="bg-white text-rose-800 px-2.5 py-0.5 rounded-lg text-[10px] uppercase font-bold border border-rose-200 shadow-2xs">
                  {b.table?.gameType ? `${b.table.gameType} Table` : 'Table'} {b.table?.number || b.tableId}
                </span>
                <span className="font-bold text-xs text-slate-900">{b.customerName}</span>
                <span className="text-slate-500 font-mono text-xs">
                  {new Date(b.bookingTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
                <button
                  onClick={() => handleDeleteBooking(b.id)}
                  title="Cancel Booking"
                  className="ml-1 p-0.5 hover:bg-rose-200 rounded-full text-rose-600 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 space-y-6">
        
        {/* ========================================================================= */}
        {/* SIMPLE SEARCH & ACTION BAR                                               */}
        {/* ========================================================================= */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-extrabold text-slate-900 font-display tracking-tight">
                Customer Search & Floor Control
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Search customer to open account, manage running table, or log a sale
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowQuickSale(true)}
                className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs transition-all gap-1.5 cursor-pointer active:scale-95"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Quick Sale</span>
              </button>

              <button
                onClick={() => setShowRegisterCustomer(true)}
                className="inline-flex items-center px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-xs transition-all gap-1.5 cursor-pointer active:scale-95"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Register Customer</span>
              </button>

              <button
                onClick={() => setShowBookTable(true)}
                className="inline-flex items-center px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl transition-all gap-1.5 cursor-pointer active:scale-95"
              >
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                <span>Book Table</span>
              </button>

              <button
                type="button"
                onClick={openFloorHistoryModal}
                aria-label="Floor History"
                className="relative group inline-flex items-center justify-center p-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl transition-all cursor-pointer active:scale-95"
              >
                <History className="h-4 w-4 text-slate-600" />
                <span className="pointer-events-none hidden group-hover:block absolute right-0 top-full mt-1.5 z-40 whitespace-nowrap px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold shadow-md">
                  Floor History
                </span>
              </button>
            </div>
          </div>

          {/* Clean Search Input */}
          <div className="relative">
            <div className="relative flex items-center bg-slate-50 hover:bg-white focus-within:bg-white rounded-xl border border-slate-200 focus-within:border-slate-900 focus-within:ring-2 focus-within:ring-slate-900/10 px-3.5 py-2.5 gap-2.5 transition-all">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                id="dashboard-customer-search"
                name="customerSearch"
                ref={globalSearchRef}
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search customer by name or phone number..."
                className="flex-1 bg-transparent text-xs text-slate-900 placeholder-slate-400 focus:outline-none font-bold"
              />
              {isSearchingCustomers && (
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400 shrink-0" />
              )}
              {globalSearch && (
                <button
                  onClick={() => {
                    setGlobalSearch('');
                    setCustomerSearchResults([]);
                  }}
                  className="text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Clean Search Results Dropdown (NO lifetime spend, NO bottom search link) */}
            {globalSearch.trim() && (() => {
              const hasRegistered = customerSearchResults.length > 0;

              return (
                <div className="absolute top-full left-0 right-0 mt-2 z-40 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden animate-in fade-in max-h-[420px] overflow-y-auto">
                  <div className="p-3">
                    {hasRegistered ? (
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5 px-1 font-mono">
                          Found {customerSearchResults.length} Customer{customerSearchResults.length > 1 ? 's' : ''}
                        </span>

                        {customerSearchResults.map((c) => {
                          const hasDebt = (c.currentCreditDue || 0) > 0;
                          return (
                            <div
                              key={c.id || c.phone}
                              onClick={() => {
                                router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                                setGlobalSearch('');
                              }}
                              className="p-3 rounded-xl hover:bg-slate-50 cursor-pointer flex items-center justify-between border border-slate-100 hover:border-slate-200 transition-all group"
                            >
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-xs group-hover:scale-105 transition-transform font-display">
                                  {c.name.slice(0, 2).toUpperCase()}
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <p className="font-bold text-xs text-slate-900">{c.name}</p>
                                    {hasDebt && (
                                      <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-mono">
                                        Due: ₹{c.currentCreditDue.toFixed(0)}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1.5">
                                    <Phone className="w-3 h-3 text-slate-400" />
                                    <span>{c.phone}</span>
                                  </p>
                                </div>
                              </div>

                              <div className="text-right">
                                <span className="text-xs font-bold text-slate-700 group-hover:text-blue-600 flex items-center gap-1 transition-colors">
                                  <span>Open Profile</span>
                                  <ArrowRight className="h-3 w-3" />
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : !isSearchingCustomers ? (
                      <div className="py-6 text-center text-slate-500 text-xs">
                        No registered customer found matching &ldquo;{globalSearch}&rdquo;
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* API / Database Error Banner */}
        {loadError && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900 shadow-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold">Failed to load floor plan data</p>
                <p className="text-xs text-rose-700 mt-0.5">{loadError}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchData}
              className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 self-start sm:self-center cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* CURRENTLY PLAYING CARDS (POOL, SNOOKER, PS4)                              */}
        {/* ========================================================================= */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 font-display uppercase tracking-wide flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600" />
              <span>Currently Playing ({activePlays.length} Active Players)</span>
            </h2>
            {loadingData && <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>

          {activePlays.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-xs">
              <Gamepad2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">No tables currently in play</p>
              <p className="text-slate-400 text-[11px] mt-0.5">
                Assign a player to Pool, Snooker, or PS4 below to start a game.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {activePlays.map((play) => {
                const isPool = play.gameType === 'Pool';
                const isSnooker = play.gameType === 'MidSnooker';
                const isPS4 = play.gameType === 'PS4';

                return (
                  <div
                    key={play.id}
                    className="bg-white rounded-xl border border-blue-200/90 hover:border-blue-400 shadow-xs hover:shadow-md transition-all p-3 min-h-[190px] flex flex-col justify-between space-y-2"
                  >
                    <div>
                      {/* Top Bar: Station badge & live duration */}
                      <div className="flex items-center justify-between gap-1.5 pb-2 border-b border-slate-100">
                        <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-md border uppercase tracking-wider flex items-center gap-1.5 truncate ${
                          isSnooker
                            ? 'bg-purple-50 text-purple-800 border-purple-200'
                            : isPS4
                            ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                            : 'bg-blue-50 text-blue-800 border-blue-200'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isSnooker ? 'bg-purple-600' : isPS4 ? 'bg-indigo-600' : 'bg-blue-600'
                          }`} />
                          <span className="truncate">{play.stationName}</span>{isPS4 && (
                            <span className="font-mono text-[9px] font-bold text-indigo-700 bg-white/80 px-1 rounded border border-indigo-200 shrink-0">
                              {play.playerCount || 1}P
                            </span>
                          )}
                        </span>

                        <div className="flex items-center gap-1 text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-200 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse"></span>
                          <span>{play.durationStr}</span>
                        </div>
                      </div>

                      {/* Customer Info */}
                      <div className="pt-2 flex items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex-1">
                          <h3 
                            onClick={() => router.push(`/customers?phone=${encodeURIComponent(play.customerPhone || play.customerName)}`)}
                            className="font-extrabold text-xs text-slate-900 hover:text-blue-600 cursor-pointer flex items-center gap-1 font-display truncate"
                          >
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="truncate">{play.customerName}</span>
                          </h3>
                          {play.customerPhone && (
                            <p className="text-[10px] text-slate-400 font-mono pl-4 truncate">
                              {play.customerPhone}
                            </p>
                          )}
                        </div>

                        {play.currentCreditDue > 0 && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-mono shrink-0 whitespace-nowrap">
                            Due: ₹{play.currentCreditDue}
                          </span>
                        )}
                      </div>

                      {/* Running charges preview */}
                      <div className="mt-2 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100 flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-slate-500 font-medium truncate">Running Table Bill:</span>
                        <span className="font-extrabold text-slate-900 font-mono whitespace-nowrap">
                          ₹{play.runningCost.toFixed(0)} <span className="text-[9px] text-slate-400 font-normal">(@ ₹{play.ratePerHour}/hr)</span>
                        </span>
                      </div>

                      {/* Cafe items count if ordered */}
                      {play.ordersCount > 0 && (
                        <p className="mt-1 text-[10px] text-slate-600 font-medium flex items-center gap-1 px-0.5">
                          <Coffee className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                          <span>{play.ordersCount} cafe items attached</span>
                        </p>
                      )}
                    </div>

                    {/* Action buttons */}
                    <div className="pt-2 border-t border-slate-100 flex items-center gap-1.5">
                      <button
                        onClick={() => setOrderVisitId(play.visitId)}
                        className="flex-1 py-1 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer"
                        title="Add cafe drinks or snacks"
                      >
                        <Coffee className="w-3 h-3 text-slate-500" />
                        <span>Order</span>
                      </button>

                      <button
                        onClick={() => router.push(`/customers?phone=${encodeURIComponent(play.customerPhone || play.customerName)}`)}
                        className="py-1 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold transition-colors flex items-center justify-center cursor-pointer"
                        title="Open customer detailed account"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      <button
                        onClick={() => handleEndTablePlay(play)}
                        disabled={endingPlayId === play.id}
                        className="flex-1 py-1 px-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold transition-all flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <StopCircle className="w-3 h-3 text-rose-400" />
                        <span>{endingPlayId === play.id ? 'Finishing...' : 'End Game'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* ACTIVE VISITS — TOP 5 MOST RECENTLY ACTIVE CUSTOMERS + TOTAL COUNT        */}
        {/* ========================================================================= */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-slate-900 font-display uppercase tracking-wide flex items-center gap-2">
                <User className="w-4 h-4 text-emerald-600" />
                <span>Active Visits</span>
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                {activeVisitsCount} Active {activeVisitsCount === 1 ? 'Customer' : 'Customers'}
              </span>
              {activeVisitsCount > 5 && (
                <span className="text-[11px] text-slate-400 font-medium">
                  Showing 5 most recent
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeVisits.length > 4 && (
                <div className="hidden lg:flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => activeVisitsScrollRef.current?.scrollBy({ left: -315, behavior: 'smooth' })}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer transition-colors"
                    title="Scroll left"
                    aria-label="Scroll active visits left"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => activeVisitsScrollRef.current?.scrollBy({ left: 315, behavior: 'smooth' })}
                    className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer transition-colors"
                    title="Scroll right"
                    aria-label="Scroll active visits right"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {activeVisitsCount > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllActiveVisitsModal(true)}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>View all {activeVisitsCount}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {activeVisits.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 text-xs text-slate-400 flex items-center justify-between">
              <span>No active customer visits in the cafe right now.</span>
              <span className="text-[11px] font-mono text-slate-400">Assign a table or search customer to begin</span>
            </div>
          ) : (
            <div
              ref={activeVisitsScrollRef}
              className="flex items-stretch gap-3 overflow-x-auto scroll-smooth pb-2"
            >
              {activeVisits.map((visit) => {
                const profileHref = `/customers?phone=${encodeURIComponent(visit.customerPhone || String(visit.customerId))}`;
                const runningTables = visit.activeTables || [];
                const isTableRunning = runningTables.length > 0 || visit.activeTablesCount > 0;
                const netTotal = typeof visit.netTotal === 'number'
                  ? visit.netTotal
                  : Math.round((Math.max(0, visit.balanceDue - (visit.advanceBalance || 0)) + (visit.previousCreditDue || 0)) * 100) / 100;

                return (
                  <div
                    key={visit.id}
                    className={`shrink-0 ${
                      activeVisits.length > 1 ? 'w-[88%]' : 'w-full'
                    } sm:w-[calc((100%-12px)/2)] lg:w-[calc((100%-36px)/4)] bg-white rounded-xl border border-slate-200 hover:border-slate-300 shadow-xs hover:shadow-md p-3 min-h-[190px] flex flex-col justify-between gap-2 transition-all`}
                  >
                    {/* Customer Name, Visit Start Time & Running Table Indicator */}
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => router.push(profileHref)}
                        className="text-left min-w-0 flex-1 group cursor-pointer"
                        title={`Open ${visit.customerName} profile`}
                      >
                        <p className="text-xs font-extrabold text-slate-900 group-hover:text-blue-600 truncate font-display transition-colors">
                          {visit.customerName}
                        </p>
                        <p className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                          Started {formatShortTime(visit.startTime)}
                          {visit.ordersCount > 0 ? ` • ${visit.ordersCount} ${visit.ordersCount === 1 ? 'item' : 'items'}` : ''}
                        </p>
                      </button>

                      {isTableRunning && (
                        <div
                          className="relative group/table shrink-0"
                          title={
                            runningTables.length > 0
                              ? runningTables
                                  .map((t) => `${t.stationName} (${formatShortTime(t.startTime)})`)
                                  .join(' | ')
                              : `${visit.activeTablesCount} table running`
                          }
                        >
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-bold cursor-default">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                            <span>{runningTables.length > 1 ? `${runningTables.length} Live` : 'Live'}</span>
                          </span>

                          {runningTables.length > 0 && (
                            <div className="hidden group-hover/table:block absolute right-0 top-full mt-1.5 z-40 w-56 rounded-xl bg-slate-900 text-white p-2.5 shadow-xl border border-slate-700 pointer-events-none">
                              <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-400 mb-1.5">
                                Running {runningTables.length === 1 ? 'Table' : 'Tables'}
                              </p>
                              <div className="space-y-1.5">
                                {runningTables.map((t) => (
                                  <div key={t.id} className="flex items-start justify-between gap-2 text-[11px]">
                                    <span className="font-semibold text-white flex items-center gap-1.5 min-w-0">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                                      <span className="truncate">{t.stationName}</span>
                                    </span>
                                    <span className="font-mono text-[10px] text-slate-300 shrink-0 whitespace-nowrap">
                                      {formatShortTime(t.startTime)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Visit Total, Outstanding, Net Total Breakdown */}
                    <button
                      type="button"
                      onClick={() => router.push(profileHref)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200/80 flex flex-col gap-0.5 text-left cursor-pointer transition-colors"
                      title="View full visit bill"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 font-medium truncate">
                          Visit total
                          {visit.paidAmount > 0 && (
                            <span className="text-[9px] text-emerald-700 font-mono ml-1">
                              (-₹{visit.paidAmount.toFixed(0)})
                            </span>
                          )}
                        </span>
                        <span className="font-mono font-semibold text-slate-800 shrink-0">
                          ₹{visit.totalBill.toFixed(0)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-500 font-medium truncate">Outstanding</span>
                        <span className={`font-mono font-semibold shrink-0 ${visit.previousCreditDue > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                          ₹{visit.previousCreditDue.toFixed(0)}
                        </span>
                      </div>

                      <div className="pt-0.5 mt-0.5 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-700">Net Total</span>
                        <span className="font-mono font-bold text-slate-900 shrink-0">
                          ₹{netTotal.toFixed(0)}
                        </span>
                      </div>
                    </button>

                    {/* Compact Action Buttons: Add Item, Add Table, Pay */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setOrderVisitId(visit.id)}
                        className="py-1 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-[11px] font-bold flex items-center justify-center gap-0.5 cursor-pointer transition-colors whitespace-nowrap"
                        title="Add cafe items to this visit"
                      >
                        <Plus className="w-3 h-3 shrink-0" />
                        <span>Item</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setTableTargetVisit(visit)}
                        className="py-1 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-[11px] font-bold flex items-center justify-center gap-0.5 cursor-pointer transition-colors whitespace-nowrap"
                        title="Assign a table to this visit"
                      >
                        <Plus className="w-3 h-3 shrink-0" />
                        <span>Table</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPayTargetVisit(visit)}
                        className="py-1 px-2 rounded-lg bg-slate-900 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                        title="Settle & close visit"
                      >
                        <CreditCard className="w-3 h-3 shrink-0" />
                        <span>Pay</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* FLOOR STATIONS & AVAILABILITY GRID (POOL, SNOOKER, PS4)                  */}
        {/* ========================================================================= */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 font-display uppercase tracking-wide flex items-center gap-2">
              <Layers className="w-4 h-4 text-slate-700" />
              <span>Floor Stations & Readiness ({tables.length} Stations in {gameGroups.length} Categories)</span>
            </h3>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {tables.filter(t => t.status === 'available').length} Available
              </span>
              <span className="flex items-center gap-1.5 text-blue-700 font-semibold">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                {tables.filter(t => t.status === 'occupied').length} Occupied
              </span>
            </div>
          </div>

          {gameGroups.length === 0 ? (
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-8 text-center text-slate-400 text-xs">
              <Layers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">
                {loadError ? 'Floor stations unavailable while server connection is down' : 'No floor stations created yet'}
              </p>
              <p className="text-slate-400 text-[11px] mt-0.5">
                {loadError
                  ? 'Fix the server/database connection above and click Retry.'
                  : "Use the '+ Add Table' button in the navigation bar to configure lounge stations."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {gameGroups.map((group) => {
                const totalCount = group.tables.length;
                const availableCount = group.tables.filter((t) => t.status === 'available').length;
                const isSnooker = group.gameType === 'MidSnooker';
                const isPS4 = group.gameType === 'PS4';

                // Human-readable game label with clean spacing
                const gameLabel = group.gameType === 'MidSnooker'
                  ? 'Mid Snooker'
                  : group.gameType === 'PS4'
                  ? 'PlayStation 4'
                  : group.gameType;

                // Rate calculation across tables in this group
                const tableRates = group.tables.map(t => t.ratePerHour || group.ratePerHour).filter(Boolean);
                const minRate = tableRates.length ? Math.min(...tableRates) : group.ratePerHour;
                const maxRate = tableRates.length ? Math.max(...tableRates) : group.ratePerHour;
                const rateDisplay = minRate === maxRate ? `₹${minRate}/hr` : `₹${minRate} - ₹${maxRate}/hr`;

                return (
                  <div
                    key={group.gameType}
                    className="bg-white rounded-2xl border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-md transition-all flex flex-col justify-between overflow-hidden"
                  >
                    {/* Game Type Header */}
                    <div className="p-4 border-b border-slate-100 bg-gradient-to-r from-slate-50/80 to-white flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm border shadow-2xs shrink-0 ${
                            isSnooker
                              ? 'bg-purple-50 text-purple-700 border-purple-200'
                              : isPS4
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {isPS4 ? (
                            <Gamepad2 className="w-5 h-5" />
                          ) : isSnooker ? (
                            <Layers className="w-5 h-5" />
                          ) : (
                            <CircleDot className="w-5 h-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-base font-extrabold text-slate-900 font-display truncate">
                            {gameLabel}
                          </h4>
                          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 font-medium mt-0.5">
                            <span className="font-bold text-slate-700 font-mono">{rateDisplay}</span>
                            <span className="text-slate-300">•</span>
                            <span className="whitespace-nowrap">
                              {totalCount} {totalCount === 1 ? (isPS4 ? 'Station' : 'Table') : (isPS4 ? 'Stations' : 'Tables')}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Availability status badge */}
                      <div className="shrink-0 pt-0.5">
                        {availableCount === totalCount ? (
                          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/90 flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                            All Free ({totalCount})
                          </span>
                        ) : availableCount === 0 ? (
                          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/90 flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
                            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                            All Full ({totalCount})
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200/90 flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
                            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
                            {availableCount}/{totalCount} Free
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Tables included in this Game Type card */}
                    <div className="p-4 space-y-3 flex-1 flex flex-col justify-start">
                      {group.tables.map((table) => {
                        const isOccupied = table.status === 'occupied';
                        const activePlay = activePlays.find((p) => p.tableId === table.id);
                        const tableDisplayName = table.name || (isPS4 ? `Station ${table.number}` : `Table ${table.number}`);
                        const hasCustomRate = table.ratePerHour && table.ratePerHour !== group.ratePerHour;
                        const currentRate = table.ratePerHour || group.ratePerHour;

                        return (
                          <div
                            key={table.id}
                            className={`p-3.5 rounded-xl border transition-all ${
                              isOccupied
                                ? 'bg-blue-50/60 border-blue-200 shadow-2xs'
                                : 'bg-slate-50/70 border-slate-200/90 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {/* Primary Row: Table Name & Availability Status */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span className="font-extrabold text-sm text-slate-900 font-display truncate" title={tableDisplayName}>
                                  {tableDisplayName}
                                </span>
                                {table.name && (
                                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                    (#{table.number})
                                  </span>
                                )}
                              </div>

                              <span
                                className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full border uppercase tracking-wider shrink-0 ${
                                  isOccupied
                                    ? 'bg-blue-100 text-blue-800 border-blue-200'
                                    : 'bg-emerald-100/70 text-emerald-800 border-emerald-200'
                                }`}
                              >
                                {isOccupied ? 'Occupied' : 'Available'}
                              </span>
                            </div>

                            {/* Secondary Row: Rate & Action Buttons */}
                            <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-bold text-slate-700 font-mono">
                                  ₹{currentRate}/hr
                                </span>
                                {hasCustomRate ? (
                                  <span className="text-[9px] font-semibold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.2 rounded-md shrink-0">
                                    Custom
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400 font-medium shrink-0">
                                    Standard
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {!isOccupied ? (
                                  <>
                                    {/* Edit Name & Price Button */}
                                    <button
                                      onClick={() => handleStartRenameTable(table)}
                                      title="Edit Table Name & Price"
                                      className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>

                                    {/* Delete Button */}
                                    <button
                                      onClick={() => handleDeleteTable(table)}
                                      title="Delete table from database"
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>

                                    <button
                                      onClick={() => setSelectedAssignTable(table)}
                                      className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all shadow-2xs hover:shadow-xs flex items-center gap-1 cursor-pointer active:scale-95 ml-1"
                                    >
                                      <span>+ Assign</span>
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 font-mono tracking-wider uppercase">
                                    In Play
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Active play info if occupied */}
                            {isOccupied && activePlay && (
                              <div className="mt-2.5 pt-2 border-t border-blue-100 flex items-center justify-between text-xs">
                                <button
                                  onClick={() =>
                                    router.push(
                                      `/customers?phone=${encodeURIComponent(
                                        activePlay.customerPhone || activePlay.customerName
                                      )}`
                                    )
                                  }
                                  className="font-bold text-slate-900 hover:text-blue-600 truncate pr-2 flex items-center gap-1.5 max-w-[65%]"
                                  title="Open customer profile"
                                >
                                  <User className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                  <span className="truncate">{activePlay.customerName}</span>
                                </button>

                                <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md border border-blue-200/80 shrink-0">
                                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse" />
                                  <span>{activePlay.durationStr}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </main>

      {/* Modals */}
      {editingTable && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-sm shadow-xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-4 border-b border-slate-100 bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-slate-900 font-display">Edit Table Name & Price</h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {editingTable.gameType} #{editingTable.number}
                </p>
              </div>
              <button
                onClick={() => setEditingTable(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRenameTable} className="p-5 space-y-4">
              {renameError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                  {renameError}
                </div>
              )}

              <div className="space-y-3.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider font-mono mb-1.5">
                    Custom Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    placeholder="e.g. VIP Pool, Corner Snooker, Star Table"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-slate-500 bg-white"
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider font-mono mb-1.5">
                    Hourly Price / Rate (₹/hr)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-sm font-mono text-slate-400">₹</span>
                    <input
                      type="number"
                      required
                      min="0"
                      step="10"
                      value={renameRate}
                      onChange={(e) => setRenameRate(e.target.value)}
                      placeholder="160"
                      className="w-full pl-8 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono font-bold focus:outline-none focus:ring-1 focus:ring-slate-500 bg-white"
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1 font-mono">
                    Time played on this table will be billed at this hourly rate.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTable(null)}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={renameLoading || !renameValue.trim()}
                  className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all disabled:opacity-40 cursor-pointer"
                >
                  {renameLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showRegisterCustomer && (
        <RegisterCustomerModal
          onClose={() => setShowRegisterCustomer(false)}
          onSuccess={() => {
            setShowRegisterCustomer(false);
            fetchData();
          }}
        />
      )}

      {selectedAssignTable && (
        <AssignTableModal
          table={selectedAssignTable}
          onClose={() => setSelectedAssignTable(null)}
          onSuccess={() => {
            setSelectedAssignTable(null);
            fetchData();
          }}
        />
      )}

      {showQuickSale && (
        <QuickSaleModal 
          onClose={() => setShowQuickSale(false)}
          onSuccess={fetchData}
        />
      )}

      {showBookTable && (
        <BookTableModal
          tables={tables}
          onClose={() => setShowBookTable(false)}
          onSuccess={() => {
            setShowBookTable(false);
            fetchData();
          }}
        />
      )}

      {orderVisitId && (
        <AddOrderModal
          sessionId={orderVisitId}
          onClose={() => setOrderVisitId(null)}
          onSuccess={() => {
            setOrderVisitId(null);
            fetchData();
          }}
        />
      )}

      {tableTargetVisit && (
        <CustomerAddTableModal
          customer={{
            id: tableTargetVisit.customerId,
            name: tableTargetVisit.customerName,
            phone: tableTargetVisit.customerPhone
          }}
          tables={tables}
          onClose={() => setTableTargetVisit(null)}
          onSuccess={() => {
            setTableTargetVisit(null);
            fetchData();
          }}
        />
      )}

      {payTargetVisit && (
        <VisitPaymentCloseModal
          visitId={payTargetVisit.id}
          customerName={payTargetVisit.customerName}
          customerId={payTargetVisit.customerId}
          customerPhone={payTargetVisit.customerPhone}
          visitTotal={payTargetVisit.balanceDue}
          previousCreditDue={payTargetVisit.previousCreditDue}
          advanceBalance={payTargetVisit.advanceBalance}
          onClose={() => setPayTargetVisit(null)}
          onSuccess={() => {
            setPayTargetVisit(null);
            fetchData();
          }}
        />
      )}

      {showAllActiveVisitsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/70">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  All Active Visits ({activeVisitsCount})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sorted by most recent activity in the lounge
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllActiveVisitsModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {allActiveVisits.map((visit, idx) => (
                <div
                  key={visit.id}
                  className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllActiveVisitsModal(false);
                      router.push(`/customers?phone=${encodeURIComponent(visit.customerPhone || String(visit.customerId))}`);
                    }}
                    className="text-left min-w-0 flex-1 cursor-pointer group"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono font-bold text-slate-400">#{idx + 1}</span>
                      <span className="text-xs font-extrabold text-slate-900 group-hover:text-blue-600 truncate">
                        {visit.customerName}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        • Started {formatShortTime(visit.startTime)}
                      </span>
                      {(visit.activeTables && visit.activeTables.length > 0) && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-bold"
                          title={visit.activeTables.map((t) => `${t.stationName} (${formatShortTime(t.startTime)})`).join(' | ')}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          <span>{visit.activeTables.map((t) => t.stationName).join(', ')}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                      Visit: <strong className="text-slate-800">₹{visit.totalBill.toFixed(0)}</strong>
                      {' • '}Outstanding: <strong className={visit.previousCreditDue > 0 ? 'text-rose-700' : 'text-slate-700'}>₹{visit.previousCreditDue.toFixed(0)}</strong>
                      {' • '}Net: <strong className="text-slate-900">₹{(typeof visit.netTotal === 'number' ? visit.netTotal : Math.max(0, visit.balanceDue - (visit.advanceBalance || 0)) + visit.previousCreditDue).toFixed(0)}</strong>
                      {visit.ordersCount > 0 ? ` • ${visit.ordersCount} items` : ''}
                    </p>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllActiveVisitsModal(false);
                        setOrderVisitId(visit.id);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold cursor-pointer"
                    >
                      + Item
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllActiveVisitsModal(false);
                        setTableTargetVisit(visit);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold cursor-pointer"
                    >
                      + Table
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllActiveVisitsModal(false);
                        setPayTargetVisit(visit);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Pay
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* RIGHT SLIDE-OVER PANEL: TODAY'S FLOOR HISTORY (LIKE NOTIFICATIONS PANEL) */}
      {showFloorHistory && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setShowFloorHistory(false)}
          />
          <aside className="relative z-10 w-full max-w-md h-full bg-white border-l border-slate-200 shadow-2xl flex flex-col">
            {/* Panel Header */}
            <div className="px-4 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <History className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900 truncate">Floor History</h3>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                      Today
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {floorHistory?.date ? `${floorHistory.date} • ` : ''}Clears tomorrow
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={loadFloorHistory}
                  disabled={loadingFloorHistory}
                  title="Refresh"
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingFloorHistory ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowFloorHistory(false)}
                  aria-label="Close floor history"
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Compact Filter Bar */}
            {floorHistory && (
              <div className="px-4 py-2.5 border-b border-slate-100 bg-white space-y-2 shrink-0">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { key: 'all', label: `All (${floorHistory.summary.totalEvents})` },
                      { key: 'payment', label: `Paid (${floorHistory.summary.paymentsToday})` },
                      { key: 'order', label: `Orders (${floorHistory.summary.ordersToday})` },
                      { key: 'table', label: `Tables (${floorHistory.summary.tablesStartedToday})` },
                      { key: 'credit', label: 'Credit' }
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setHistoryFilter(tab.key)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        historyFilter === tab.key
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-slate-500">Collected today</span>
                  <span className="font-bold text-emerald-700">
                    ₹{floorHistory.summary.totalCollectedToday.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            )}

            {/* Notification Feed */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loadingFloorHistory && !floorHistory ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <span>Loading today&apos;s activity...</span>
                </div>
              ) : floorHistoryError ? (
                <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{floorHistoryError}</span>
                </div>
              ) : (() => {
                const filteredEvents = (floorHistory?.events || []).filter((ev) => {
                  if (historyFilter === 'all') return true;
                  if (historyFilter === 'table') return ev.category === 'table_start' || ev.category === 'table_stop';
                  return ev.category === historyFilter;
                });

                if (filteredEvents.length === 0) {
                  return (
                    <div className="px-6 py-16 text-center space-y-1.5">
                      <Clock className="w-6 h-6 text-slate-300 mx-auto" />
                      <p className="text-xs font-bold text-slate-700">No floor activity yet today</p>
                      <p className="text-[11px] text-slate-500">
                        Table starts, orders, bill payments, and credit entries from today appear here live.
                      </p>
                    </div>
                  );
                }

                return filteredEvents.map((ev) => {
                  const timeStr = new Date(ev.timestamp).toLocaleTimeString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true
                  });

                  const badgeStyle =
                    ev.category === 'payment'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : ev.category === 'order'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : ev.category === 'table_start'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : ev.category === 'table_stop'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200';

                  const IconComp =
                    ev.category === 'payment'
                      ? CheckCircle2
                      : ev.category === 'order'
                        ? Coffee
                        : ev.category === 'table_start'
                          ? Activity
                          : ev.category === 'table_stop'
                            ? StopCircle
                            : CreditCard;

                  return (
                    <div
                      key={ev.id}
                      className="px-4 py-3 hover:bg-slate-50 transition-colors flex items-start justify-between gap-2.5"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className={`p-1.5 rounded-lg border shrink-0 mt-0.5 ${badgeStyle}`}>
                          <IconComp className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          {ev.customerPhone ? (
                            <button
                              type="button"
                              onClick={() => {
                                setShowFloorHistory(false);
                                router.push(`/customers?phone=${encodeURIComponent(ev.customerPhone!)}`);
                              }}
                              className="text-xs font-bold text-slate-900 hover:underline text-left leading-snug block cursor-pointer"
                            >
                              {ev.headline}
                            </button>
                          ) : (
                            <p className="text-xs font-bold text-slate-900 leading-snug">{ev.headline}</p>
                          )}
                          <p className="text-[11px] text-slate-500 leading-snug">{ev.detail}</p>
                        </div>
                      </div>

                      <div className="text-right shrink-0 pt-0.5">
                        <span className="text-[10px] font-mono font-semibold text-slate-400 block">
                          {timeStr}
                        </span>
                        {typeof ev.outstanding === 'number' && ev.outstanding > 0 && (
                          <span className="text-[10px] font-mono font-bold text-rose-700 block mt-0.5">
                            Due ₹{ev.outstanding.toLocaleString('en-IN')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </aside>
        </div>
      )}

    </div>
  );
}
