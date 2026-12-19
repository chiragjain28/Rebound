'use client';

import React, { useState, useEffect } from 'react';
import { api } from '../../lib/api';
import { BuyCigaretteBillForm } from './BuyCigaretteBillForm';
import {
  Cigarette,
  Plus,
  Trash2,
  Loader2,
  Image as ImageIcon,
  Edit3,
  Search,
  Save,
  X,
  Receipt,
  ShieldCheck,
  ChevronDown,
  CalendarDays,
  BarChart2
} from 'lucide-react';

interface DailyBrandSale {
  date: string;
  sticks: number;
  revenue: number;
}

interface DailyDateTotal {
  date: string;
  sticks: number;
  revenue: number;
}

interface CigaretteStockRow {
  id: number;
  menuItemId: number;
  name: string;
  price: number;
  sticksPerPacket: number;
  sellPerBox: number;
  totalSticks: number;
  packets: number;
  looseSticks: number;
  openingSticks: number;
  openingBoxes: number;
  openingLoose: number;
  closingSticks: number;
  closingBoxes: number;
  closingLoose: number;
  manualAdjustInMonth: number;
  totalAvailableSticks: number;
  totalAvailableBoxes: number;
  totalAvailableLoose: number;
  remainingSaleValue: number;
  remainingCostValue: number;
  boughtBoxes: number;
  boughtSticks: number;
  boughtAmount: number;
  costPerBox: number | null;
  costPerStick: number | null;
  openingCostPerBox?: number | null;
  costSource: 'month' | 'last_purchase' | 'opening' | 'none';
  marginPerBox: number | null;
  marginPerStick: number | null;
  marginPercentOnCost: number | null;
  todaySticksSold: number;
  todayRevenue: number;
  soldThisMonth: number;
  revenueThisMonth: number;
  actualEarnedProfit: number | null;
  cashNetProfit: number;
  expectedBatchSales: number | null;
  expectedBatchProfit: number | null;
  expectedRemainingProfit: number | null;
  dailySales: DailyBrandSale[];
}

interface CigarettePurchaseLine {
  id: number;
  menuItemId: number;
  itemName: string;
  packetsAdded: number;
  looseAdded: number;
  sticksAdded: number;
  lineAmount?: number | null;
}

interface CigarettePurchaseRecord {
  id: number;
  purchaseDate: string;
  monthKey: string;
  totalAmount: number;
  paymentMethod: string;
  hasBillPhoto: boolean;
  note?: string | null;
  recordedBy: string;
  items: CigarettePurchaseLine[];
}

interface CigaretteLogRecord {
  id: number;
  menuItemId: number;
  itemName: string;
  type: string;
  sticksDelta: number;
  sticksBefore: number;
  sticksAfter: number;
  note?: string | null;
  recordedBy: string;
  createdAt: string;
}

interface CigaretteOverviewResponse {
  month: string;
  todayIst: string;
  openingStartedAt?: string | null;
  stocks: CigaretteStockRow[];
  dailyTotals: DailyDateTotal[];
  totals: {
    totalBrands: number;
    totalPackets: number;
    totalLooseSticks: number;
    totalSticks: number;
    totalOpeningBoxes: number;
    totalOpeningLoose: number;
    totalOpeningSticks: number;
    totalClosingBoxes: number;
    totalClosingLoose: number;
    totalClosingSticks: number;
    totalRemainingSaleValue: number;
    totalRemainingCostValue: number;
    todaySticksSold: number;
    todayRevenue: number;
    totalPurchasedBoxes: number;
    totalPurchasedAmount: number;
    totalPurchasedSticks: number;
    totalSoldRevenue: number;
    totalSticksSold: number;
    totalActualEarnedProfit: number;
    totalCashNetProfit: number;
    totalExpectedBatchProfit: number;
    profit: number;
    profitPercentOnCost: number | null;
  };
  purchases: CigarettePurchaseRecord[];
  recentLogs: CigaretteLogRecord[];
}

interface DailyDateReportResponse {
  date: string;
  openingStartedAt?: string | null;
  totalSticks: number;
  totalRevenue: number;
  totalProfit: number;
  items: {
    menuItemId: number | null;
    name: string;
    price: number;
    sticks: number;
    revenue: number;
    estCost: number | null;
    estProfit: number | null;
  }[];
}

type SortKey = 'profit' | 'margin' | 'sold' | 'stock' | 'name';

interface Props {
  selectedMonth: string;
  monthLabel: string;
  todayIst: string;
  onDataChanged?: () => void;
}

function formatShortDate(dateValue: string | Date): string {
  return new Date(dateValue).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function formatDayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function formatDateTime(dateValue: string | Date): string {
  return new Date(dateValue).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatBoxesAndLoose(boxes: number, loose: number): string {
  if (boxes === 0 && loose === 0) return '0';
  if (loose === 0) return `${boxes} box`;
  if (boxes === 0) return `${loose} loose`;
  return `${boxes} box • ${loose} loose`;
}

export function CigaretteStockTab({ selectedMonth, monthLabel, todayIst, onDataChanged }: Props) {
  const [overview, setOverview] = useState<CigaretteOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // 4 Structured Sub-Sections
  const [view, setView] = useState<'ledger' | 'daily' | 'bills' | 'logs'>('ledger');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('profit');

  // Sub-section 2: Daily Sales by Exact Date
  const [selectedDayDate, setSelectedDayDate] = useState(todayIst);
  const [dailyReport, setDailyReport] = useState<DailyDateReportResponse | null>(null);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // Bulk Opening / Physical Stock Editor
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkDraft, setBulkDraft] = useState<
    Record<number, { sticksPerPacket: string; packets: string; looseSticks: string; purchaseAmount: string }>
  >({});
  const [savingBulk, setSavingBulk] = useState(false);

  // Selected Brand Breakdown Modal
  const [detailBrandId, setDetailBrandId] = useState<number | null>(null);

  // Single Brand Stock Edit Modal
  const [adjustTarget, setAdjustTarget] = useState<CigaretteStockRow | null>(null);
  const [adjPackets, setAdjPackets] = useState('0');
  const [adjLoose, setAdjLoose] = useState('0');
  const [adjPerPacket, setAdjPerPacket] = useState('10');
  const [adjNote, setAdjNote] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // Purchase Bill Modal
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);

  // Bill Photo Lightbox Modal
  const [photoPreview, setPhotoPreview] = useState<{
    id: number;
    billPhoto: string;
    totalAmount: number;
    purchaseDate: string;
  } | null>(null);
  const [loadingPhotoId, setLoadingPhotoId] = useState<number | null>(null);

  const loadOverview = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const data: CigaretteOverviewResponse = await api.get(
        `/cigarettes/overview?month=${encodeURIComponent(selectedMonth)}`
      );
      setOverview(data);
    } catch (err) {
      console.error('Failed to load cigarette overview:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadDailyDateReport = async (dateStr: string) => {
    try {
      setLoadingDaily(true);
      const data: DailyDateReportResponse = await api.get(
        `/cigarettes/daily?date=${encodeURIComponent(dateStr)}`
      );
      setDailyReport(data);
    } catch (err) {
      console.error('Failed to load daily cigarette sales:', err);
    } finally {
      setLoadingDaily(false);
    }
  };

  useEffect(() => {
    loadOverview(false);
  }, [selectedMonth]);

  useEffect(() => {
    if (view === 'daily') {
      loadDailyDateReport(selectedDayDate);
    }
  }, [view, selectedDayDate]);

  const enterBulkEditMode = () => {
    if (!overview) return;
    const initial: Record<
      number,
      { sticksPerPacket: string; packets: string; looseSticks: string; purchaseAmount: string }
    > = {};
    for (const s of overview.stocks) {
      const perPacket = Math.max(1, s.sticksPerPacket || 10);
      const boxEquiv = s.packets + s.looseSticks / perPacket;
      const prefillAmt =
        s.openingCostPerBox && s.openingCostPerBox > 0 && boxEquiv > 0
          ? String(Math.round(s.openingCostPerBox * boxEquiv))
          : '';
      initial[s.menuItemId] = {
        sticksPerPacket: String(perPacket),
        packets: String(s.packets),
        looseSticks: String(s.looseSticks),
        purchaseAmount: prefillAmt
      };
    }
    setBulkDraft(initial);
    setBulkMode(true);
    setView('ledger');
  };

  const handleSaveBulkStock = async () => {
    if (!overview || savingBulk) return;
    setSavingBulk(true);
    try {
      const entries = overview.stocks.map((s) => {
        const d = bulkDraft[s.menuItemId];
        return {
          menuItemId: s.menuItemId,
          sticksPerPacket: Math.max(1, parseInt(d?.sticksPerPacket || String(s.sticksPerPacket || 10), 10) || 10),
          packets: Math.max(0, parseInt(d?.packets || '0', 10) || 0),
          looseSticks: Math.max(0, parseInt(d?.looseSticks || '0', 10) || 0),
          purchaseAmount: Math.max(0, parseFloat(d?.purchaseAmount || '0') || 0)
        };
      });
      await api.post('/cigarettes/stock/bulk-set', { entries });
      setBulkMode(false);
      await loadOverview(true);
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message || 'Failed to save stock');
    } finally {
      setSavingBulk(false);
    }
  };

  const openAdjustModal = (row: CigaretteStockRow, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setAdjustTarget(row);
    setAdjPackets(String(row.packets));
    setAdjLoose(String(row.looseSticks));
    setAdjPerPacket(String(row.sticksPerPacket));
    setAdjNote('');
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget || savingAdjust) return;
    setSavingAdjust(true);
    try {
      await api.post(`/cigarettes/stock/${adjustTarget.menuItemId}/adjust`, {
        packets: Math.max(0, parseInt(adjPackets || '0', 10) || 0),
        looseSticks: Math.max(0, parseInt(adjLoose || '0', 10) || 0),
        sticksPerPacket: Math.max(1, parseInt(adjPerPacket || '10', 10) || 10),
        mode: 'set',
        note: adjNote.trim() || 'Physical count update'
      });
      setAdjustTarget(null);
      await loadOverview(true);
    } catch (err: any) {
      alert(err.message || 'Failed to update stock');
    } finally {
      setSavingAdjust(false);
    }
  };

  const handleViewPhoto = async (purchaseId: number) => {
    setLoadingPhotoId(purchaseId);
    try {
      const data = await api.get(`/cigarettes/purchases/${purchaseId}/photo`);
      setPhotoPreview(data);
    } catch (err: any) {
      alert(err.message || 'Could not load bill photo');
    } finally {
      setLoadingPhotoId(null);
    }
  };

  const handleDeletePurchase = async (p: CigarettePurchaseRecord) => {
    if (!confirm(`Delete bill ₹${p.totalAmount.toLocaleString('en-IN')} from ${formatShortDate(p.purchaseDate)}? Added boxes will be deducted back from stock.`)) {
      return;
    }
    try {
      await api.delete(`/cigarettes/purchases/${p.id}`);
      await loadOverview(true);
      onDataChanged?.();
    } catch (err: any) {
      alert(err.message || 'Failed to delete bill');
    }
  };

  const totals = overview?.totals;
  const detailBrand = (overview?.stocks || []).find((s) => s.menuItemId === detailBrandId) || null;

  const filteredAndSortedStocks = (overview?.stocks || [])
    .filter((s) => s.name.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    .slice()
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'stock') return b.closingSticks - a.closingSticks || a.name.localeCompare(b.name);
      if (sortBy === 'sold') return b.revenueThisMonth - a.revenueThisMonth || b.soldThisMonth - a.soldThisMonth;
      if (sortBy === 'margin') {
        const am = a.marginPerBox ?? -999999;
        const bm = b.marginPerBox ?? -999999;
        return bm - am || b.soldThisMonth - a.soldThisMonth;
      }
      const ap = a.actualEarnedProfit ?? a.revenueThisMonth * 0.001;
      const bp = b.actualEarnedProfit ?? b.revenueThisMonth * 0.001;
      return bp - ap || b.soldThisMonth - a.soldThisMonth || a.name.localeCompare(b.name);
    });

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {/* Clean Top Navigation + Primary Actions */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setView('ledger')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                view === 'ledger'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Cigarette className="w-3.5 h-3.5" />
              <span>Monthly Stock &amp; Profit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setView('daily');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                view === 'daily'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Daily Sales (By Date)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setView('bills');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                view === 'bills'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Purchase Bills ({overview?.purchases.length || 0})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBulkMode(false);
                setView('logs');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                view === 'logs'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Audit Log</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'ledger' && bulkMode ? (
              <>
                <button
                  type="button"
                  onClick={() => setBulkMode(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveBulkStock}
                  disabled={savingBulk}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Save Opening Stock</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={enterBulkEditMode}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Set Opening Stock</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPurchaseModal(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Buy Stock (Bill)</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* =============================================================== */}
        {/* SUB-SECTION 1: MONTHLY STOCK & PROFIT LEDGER                    */}
        {/* =============================================================== */}
        {view === 'ledger' && (
          <>
            {/* Clean Month Flow & True COGS Profit Bar */}
            <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <div>
                  <span className="text-slate-500">From Older Month: </span>
                  <span className="font-bold text-slate-900">
                    {formatBoxesAndLoose(totals?.totalOpeningBoxes || 0, totals?.totalOpeningLoose || 0)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Bought ({monthLabel}): </span>
                  <span className="font-bold text-slate-900">
                    {totals?.totalPurchasedBoxes || 0} box
                  </span>
                  <span className="text-slate-600 ml-1">
                    (₹{(totals?.totalPurchasedAmount || 0).toLocaleString('en-IN')})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Sold ({monthLabel}): </span>
                  <span className="font-bold text-slate-900">
                    {totals?.totalSticksSold || 0} pcs
                  </span>
                  <span className="text-slate-600 ml-1">
                    (₹{(totals?.totalSoldRevenue || 0).toLocaleString('en-IN')})
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Remaining Left: </span>
                  <span className="font-bold text-slate-900">
                    {formatBoxesAndLoose(totals?.totalClosingBoxes || 0, totals?.totalClosingLoose || 0)}
                  </span>
                  <span className="text-slate-500 ml-1">
                    (Sale Value ₹{(totals?.totalRemainingSaleValue || 0).toLocaleString('en-IN')})
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <div>
                  <span className="text-slate-500">Actual Profit Earned: </span>
                  <span className={`font-black ${(totals?.totalActualEarnedProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {(totals?.totalActualEarnedProfit || 0) >= 0 ? '+' : '-'}₹{Math.abs(totals?.totalActualEarnedProfit || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Expected (Full Batch): </span>
                  <span className="font-bold text-slate-900">
                    ₹{(totals?.totalExpectedBatchProfit || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {!bulkMode && (
              <div className="px-5 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-slate-500">
                  {overview?.openingStartedAt
                    ? `Tracking cigarette sales since ${formatDateTime(overview.openingStartedAt)} • Click any brand for daily breakdown.`
                    : `Save "Set Opening Stock" first to configure sticks/box and begin tracking sold cigarettes cleanly from that moment.`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search brand..."
                      className="w-44 pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:border-slate-500 focus:outline-none"
                    />
                  </div>
                  <div className="relative">
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortKey)}
                      className="appearance-none pl-3 pr-7 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <option value="profit">Sort: Most Profitable</option>
                      <option value="margin">Sort: Best Margin / Box</option>
                      <option value="sold">Sort: Most Sold</option>
                      <option value="stock">Sort: Most Remaining</option>
                      <option value="name">Sort: Name A–Z</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>
            )}

            {loading ? (
              <div className="py-16 flex justify-center text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Brand</th>
                      {bulkMode ? (
                        <>
                          <th className="py-3 px-3 font-semibold text-center">Sticks / Box</th>
                          <th className="py-3 px-3 font-semibold text-center">Boxes</th>
                          <th className="py-3 px-3 font-semibold text-center">Loose Sticks</th>
                          <th className="py-3 px-3 font-semibold text-center">Purchase Amt (₹)</th>
                          <th className="py-3 px-4 font-semibold text-right">New Total</th>
                        </>
                      ) : (
                        <>
                          <th className="py-3 px-3 font-semibold text-right">Older Month</th>
                          <th className="py-3 px-3 font-semibold text-right">Bought ({monthLabel})</th>
                          <th className="py-3 px-3 font-semibold text-right">Total Stock</th>
                          <th className="py-3 px-3 font-semibold text-right">Sold ({monthLabel})</th>
                          <th className="py-3 px-3 font-semibold text-right">Remaining Left</th>
                          <th className="py-3 px-3 font-semibold text-right">Margin / Box</th>
                          <th className="py-3 px-3 font-semibold text-right">Actual vs Expected</th>
                          <th className="py-3 px-4 font-semibold text-right">Actions</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAndSortedStocks.map((row) => {
                      const d = bulkDraft[row.menuItemId];
                      const draftPerPacket = Math.max(
                        1,
                        parseInt(d?.sticksPerPacket || String(row.sticksPerPacket || 10), 10) || 10
                      );
                      const draftPkt = Math.max(0, parseInt(d?.packets || '0', 10) || 0);
                      const draftLoose = Math.max(0, parseInt(d?.looseSticks || '0', 10) || 0);
                      const draftAmt = Math.max(0, parseFloat(d?.purchaseAmount || '0') || 0);
                      const draftTotalSticks = draftPkt * draftPerPacket + draftLoose;
                      const draftCostPerBox =
                        draftAmt > 0 && draftTotalSticks > 0
                          ? Math.round((draftAmt / (draftTotalSticks / draftPerPacket)) * 100) / 100
                          : null;
                      const displaySellPerBox = bulkMode
                        ? Math.round(row.price * draftPerPacket * 100) / 100
                        : row.sellPerBox;

                      return (
                        <tr
                          key={row.menuItemId}
                          onClick={() => !bulkMode && setDetailBrandId(row.menuItemId)}
                          className={!bulkMode ? 'hover:bg-slate-50/90 cursor-pointer' : ''}
                        >
                          <td className="py-3 px-4">
                            <p className="font-bold text-slate-900 text-sm">{row.name}</p>
                            <p className="text-[11px] text-slate-500">
                              ₹{row.price}/cig · ₹{displaySellPerBox}/box ({bulkMode ? draftPerPacket : row.sticksPerPacket} sticks)
                            </p>
                          </td>

                          {bulkMode ? (
                            <>
                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="number"
                                  min="1"
                                  value={d?.sticksPerPacket ?? String(row.sticksPerPacket || 10)}
                                  onChange={(e) =>
                                    setBulkDraft((prev) => ({
                                      ...prev,
                                      [row.menuItemId]: {
                                        ...prev[row.menuItemId],
                                        sticksPerPacket: e.target.value
                                      }
                                    }))
                                  }
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-center font-bold text-slate-900"
                                />
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  value={d?.packets ?? String(row.packets)}
                                  onChange={(e) =>
                                    setBulkDraft((prev) => ({
                                      ...prev,
                                      [row.menuItemId]: { ...prev[row.menuItemId], packets: e.target.value }
                                    }))
                                  }
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-center font-bold text-slate-900"
                                />
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  value={d?.looseSticks ?? String(row.looseSticks)}
                                  onChange={(e) =>
                                    setBulkDraft((prev) => ({
                                      ...prev,
                                      [row.menuItemId]: { ...prev[row.menuItemId], looseSticks: e.target.value }
                                    }))
                                  }
                                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-center text-slate-900"
                                />
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  step="1"
                                  placeholder="₹ Total cost"
                                  value={d?.purchaseAmount ?? ''}
                                  onChange={(e) =>
                                    setBulkDraft((prev) => ({
                                      ...prev,
                                      [row.menuItemId]: {
                                        ...prev[row.menuItemId],
                                        purchaseAmount: e.target.value
                                      }
                                    }))
                                  }
                                  className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 text-center font-bold text-slate-900"
                                />
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <p className="font-bold text-slate-900">{draftTotalSticks} pcs</p>
                                {draftCostPerBox !== null && (
                                  <p className="text-[11px] text-slate-500">₹{draftCostPerBox}/box</p>
                                )}
                              </td>
                            </>
                          ) : (
                            <>
                              {/* From Older Month */}
                              <td className="py-3 px-3 text-right">
                                {row.openingSticks > 0 ? (
                                  <>
                                    <p className="font-bold text-slate-900">
                                      {formatBoxesAndLoose(row.openingBoxes, row.openingLoose)}
                                    </p>
                                    <p className="text-[11px] text-slate-500">{row.openingSticks} pcs</p>
                                  </>
                                ) : (
                                  <span className="text-slate-400">0</span>
                                )}
                              </td>

                              {/* Bought This Month */}
                              <td className="py-3 px-3 text-right">
                                {row.boughtBoxes > 0 || row.boughtAmount > 0 ? (
                                  <>
                                    <p className="font-bold text-slate-900">
                                      {row.boughtBoxes} box ({row.boughtSticks} pcs)
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      ₹{row.boughtAmount.toLocaleString('en-IN')}
                                      {row.costPerBox ? ` • ₹${row.costPerBox}/box` : ''}
                                    </p>
                                  </>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>

                              {/* Total Available Stock in Month (Older + Bought + Manual Adjust) */}
                              <td className="py-3 px-3 text-right">
                                <p className="font-bold text-slate-900">
                                  {formatBoxesAndLoose(row.totalAvailableBoxes, row.totalAvailableLoose)}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {row.totalAvailableSticks} pcs
                                  {row.manualAdjustInMonth !== 0 && (
                                    <span className="ml-1">
                                      ({row.manualAdjustInMonth > 0 ? '+' : ''}{row.manualAdjustInMonth} adj)
                                    </span>
                                  )}
                                </p>
                              </td>

                              {/* Sold This Month */}
                              <td className="py-3 px-3 text-right">
                                {row.soldThisMonth > 0 ? (
                                  <>
                                    <p className="font-bold text-slate-900">{row.soldThisMonth} pcs</p>
                                    <p className="text-[11px] text-slate-500">
                                      ₹{row.revenueThisMonth.toLocaleString('en-IN')}
                                    </p>
                                  </>
                                ) : (
                                  <span className="text-slate-400">0 pcs</span>
                                )}
                              </td>

                              {/* Remaining Left (Closing Stock) */}
                              <td className="py-3 px-3 text-right">
                                <p
                                  className={`font-bold ${
                                    row.closingSticks === 0
                                      ? 'text-slate-400'
                                      : row.closingSticks < row.sticksPerPacket
                                        ? 'text-amber-700'
                                        : 'text-slate-900'
                                  }`}
                                >
                                  {formatBoxesAndLoose(row.closingBoxes, row.closingLoose)}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {row.closingSticks} pcs
                                  {row.closingSticks > 0 ? ` • ₹${row.remainingSaleValue.toLocaleString('en-IN')}` : ''}
                                </p>
                              </td>

                              {/* Margin / Box */}
                              <td className="py-3 px-3 text-right">
                                {row.marginPerBox !== null ? (
                                  <>
                                    <p className={`font-bold ${row.marginPerBox >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                      {row.marginPerBox >= 0 ? '+' : ''}₹{row.marginPerBox}/box
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      ₹{row.marginPerStick}/cig
                                      {row.marginPercentOnCost !== null ? ` (${row.marginPercentOnCost}%)` : ''}
                                    </p>
                                  </>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Add bill</span>
                                )}
                              </td>

                              {/* Actual Profit vs Expected Profit */}
                              <td className="py-3 px-3 text-right">
                                {row.actualEarnedProfit !== null ? (
                                  <>
                                    <p className={`font-black ${row.actualEarnedProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                                      {row.actualEarnedProfit >= 0 ? '+' : '-'}₹{Math.abs(row.actualEarnedProfit).toLocaleString('en-IN')} actual
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      {row.expectedBatchProfit !== null
                                        ? `Expected: +₹${row.expectedBatchProfit.toLocaleString('en-IN')}`
                                        : row.expectedRemainingProfit !== null && row.expectedRemainingProfit > 0
                                          ? `Stock profit left: +₹${row.expectedRemainingProfit.toLocaleString('en-IN')}`
                                          : `Cash: ${row.cashNetProfit >= 0 ? '+' : '-'}₹${Math.abs(row.cashNetProfit).toLocaleString('en-IN')}`}
                                    </p>
                                  </>
                                ) : row.revenueThisMonth > 0 ? (
                                  <span className="text-[11px] font-medium text-slate-600">
                                    ₹{row.revenueThisMonth.toLocaleString('en-IN')} sales
                                  </span>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>

                              {/* Row Actions */}
                              <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setDetailBrandId(row.menuItemId)}
                                    title="Daily sales & P&L details"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <BarChart2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => openAdjustModal(row, e)}
                                    title="Edit stock"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {/* =============================================================== */}
        {/* SUB-SECTION 2: DAILY SALES BY DATE                              */}
        {/* =============================================================== */}
        {view === 'daily' && (
          <div className="p-5 space-y-5">
            {/* Quick Day Selector Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDayDate(todayIst)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    selectedDayDate === todayIst
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Today
                </button>

                <input
                  type="date"
                  value={selectedDayDate}
                  onChange={(e) => e.target.value && setSelectedDayDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-900"
                />
              </div>

              <div className="flex items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-500">Sold: </span>
                  <span className="font-bold text-slate-900">{dailyReport?.totalSticks || 0} cigarettes</span>
                </div>
                <div>
                  <span className="text-slate-500">Revenue: </span>
                  <span className="font-bold text-slate-900">
                    ₹{(dailyReport?.totalRevenue || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Est. Profit: </span>
                  <span className="font-bold text-emerald-700">
                    +₹{(dailyReport?.totalProfit || 0).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Brands Sold on Selected Date */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Sold on {formatDayLabel(selectedDayDate)}
              </h3>

              {loadingDaily ? (
                <div className="py-10 flex justify-center text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : (dailyReport?.items.length || 0) === 0 ? (
                <div className="py-10 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                  No cigarettes sold on {formatDayLabel(selectedDayDate)}.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Cigarette Brand</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Qty Sold</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Price / cig</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Sales Revenue</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Est. Cost</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Day Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dailyReport?.items.map((item) => (
                        <tr key={item.name} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-bold text-slate-900">{item.name}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">{item.sticks} pcs</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">₹{item.price}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                            ₹{item.revenue.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600">
                            {item.estCost !== null ? `₹${item.estCost.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold text-emerald-700">
                            {item.estProfit !== null
                              ? `${item.estProfit >= 0 ? '+' : '-'}₹${Math.abs(item.estProfit).toLocaleString('en-IN')}`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* All Active Days in Selected Month */}
            <div className="space-y-2 pt-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                All Days in {monthLabel} (Click any day to view brands)
              </h3>
              {(overview?.dailyTotals.length || 0) === 0 ? (
                <div className="py-6 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                  No cigarette sales recorded in {monthLabel} yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                  {overview?.dailyTotals.map((d) => {
                    const isSelected = selectedDayDate === d.date;
                    return (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => setSelectedDayDate(d.date)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50/70 text-slate-800 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <p className={`text-[11px] font-medium ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                          {formatDayLabel(d.date)}
                        </p>
                        <p className="text-sm font-bold mt-0.5">{d.sticks} pcs</p>
                        <p className={`text-xs ${isSelected ? 'text-emerald-300' : 'text-slate-600'}`}>
                          ₹{d.revenue.toLocaleString('en-IN')}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* SUB-SECTION 3: PURCHASE BILLS & UPLOADED PHOTOS                 */}
        {/* =============================================================== */}
        {view === 'bills' && (
          <div className="p-5 space-y-2.5">
            {(overview?.purchases.length || 0) === 0 ? (
              <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                No cigarette purchase bills recorded for {monthLabel}.
              </div>
            ) : (
              overview?.purchases.map((p) => (
                <div key={p.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {formatShortDate(p.purchaseDate)} • ₹{p.totalAmount.toLocaleString('en-IN')}
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.paymentMethod}{p.note ? ` • ${p.note}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.hasBillPhoto && (
                        <button
                          type="button"
                          onClick={() => handleViewPhoto(p.id)}
                          disabled={loadingPhotoId === p.id}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          {loadingPhotoId === p.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ImageIcon className="w-3.5 h-3.5" />
                          )}
                          <span>Bill Photo</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeletePurchase(p)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete bill"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {p.items.map((item) => (
                      <span
                        key={item.id}
                        className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 border border-slate-200"
                      >
                        {item.itemName}: {item.packetsAdded} box ({item.sticksAdded} sticks)
                        {item.lineAmount ? ` • ₹${item.lineAmount.toLocaleString('en-IN')}` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* SUB-SECTION 4: ANTI-THEFT AUDIT LOG                             */}
        {/* =============================================================== */}
        {view === 'logs' && (
          <div className="p-5 space-y-2 max-h-[540px] overflow-y-auto">
            {(overview?.recentLogs.length || 0) === 0 ? (
              <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                No stock movements logged yet.
              </div>
            ) : (
              overview?.recentLogs.map((l) => {
                const isPositive = l.sticksDelta >= 0;
                return (
                  <div
                    key={l.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">{l.itemName}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            l.type === 'SALE'
                              ? 'bg-blue-50 text-blue-700'
                              : l.type === 'PURCHASE' || l.type === 'OPENING'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {l.type}
                        </span>
                        <span className="text-slate-400">{formatDateTime(l.createdAt)}</span>
                      </div>
                      <p className="text-slate-500 mt-0.5 truncate">
                        By {l.recordedBy}{l.note ? ` • ${l.note}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-bold ${isPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {isPositive ? '+' : ''}{l.sticksDelta} sticks
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {l.sticksBefore} → {l.sticksAfter}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODAL 1: BRAND MONTHLY P&L & DAY-BY-DAY BREAKDOWN                 */}
      {/* ================================================================= */}
      {detailBrand && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">{detailBrand.name}</h3>
                <p className="text-xs text-slate-500">
                  {monthLabel} • Sell ₹{detailBrand.price}/cig (₹{detailBrand.sellPerBox}/box of {detailBrand.sticksPerPacket})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailBrandId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">From Older Month (Opening Stock)</span>
                  <span className="font-bold text-slate-900">
                    {formatBoxesAndLoose(detailBrand.openingBoxes, detailBrand.openingLoose)} ({detailBrand.openingSticks} pcs)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{monthLabel} Bought</span>
                  <span className="font-bold text-slate-900">
                    {detailBrand.boughtBoxes} boxes ({detailBrand.boughtSticks} pcs) • ₹{detailBrand.boughtAmount.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Available Stock</span>
                  <span className="font-bold text-slate-900">
                    {formatBoxesAndLoose(detailBrand.totalAvailableBoxes, detailBrand.totalAvailableLoose)} ({detailBrand.totalAvailableSticks} pcs)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cost per Box / Cigarette</span>
                  <span className="font-semibold text-slate-900">
                    {detailBrand.costPerBox !== null
                      ? `₹${detailBrand.costPerBox}/box (₹${detailBrand.costPerStick}/cig)${detailBrand.costSource === 'last_purchase' ? ' • prev bill' : ''}`
                      : 'Not recorded yet'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Margin per Box</span>
                  <span className={`font-bold ${(detailBrand.marginPerBox || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {detailBrand.marginPerBox !== null
                      ? `+₹${detailBrand.marginPerBox}/box (+₹${detailBrand.marginPerStick}/cig • ${detailBrand.marginPercentOnCost}%)`
                      : '—'}
                  </span>
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Sold in {monthLabel}</span>
                    <span className="font-bold text-slate-900">
                      {detailBrand.soldThisMonth} pcs • ₹{detailBrand.revenueThisMonth.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Remaining Left at End of {monthLabel}</span>
                    <span className="font-bold text-slate-900">
                      {formatBoxesAndLoose(detailBrand.closingBoxes, detailBrand.closingLoose)} ({detailBrand.closingSticks} pcs • Value ₹{detailBrand.remainingSaleValue.toLocaleString('en-IN')})
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="flex justify-between font-bold text-sm">
                    <span className="text-slate-800">Actual Profit Earned (on sold sticks)</span>
                    <span className={(detailBrand.actualEarnedProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      {detailBrand.actualEarnedProfit !== null
                        ? `${detailBrand.actualEarnedProfit >= 0 ? '+' : '-'}₹${Math.abs(detailBrand.actualEarnedProfit).toLocaleString('en-IN')}`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Cash Flow Net (Sales − Bills Paid in {monthLabel})</span>
                    <span className={`font-bold ${detailBrand.cashNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {detailBrand.cashNetProfit >= 0 ? '+' : '-'}₹{Math.abs(detailBrand.cashNetProfit).toLocaleString('en-IN')}
                    </span>
                  </div>
                  {detailBrand.expectedBatchProfit !== null && (
                    <div className="flex justify-between text-slate-600">
                      <span>Expected Full Batch Profit ({detailBrand.boughtBoxes} boxes)</span>
                      <span className="font-bold text-slate-900">
                        +₹{detailBrand.expectedBatchProfit.toLocaleString('en-IN')} (Sale ₹{detailBrand.expectedBatchSales?.toLocaleString('en-IN')})
                      </span>
                    </div>
                  )}
                  {detailBrand.expectedRemainingProfit !== null && detailBrand.closingSticks > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Profit Still Locked in Remaining Stock</span>
                      <span className="font-bold text-emerald-700">
                        +₹{detailBrand.expectedRemainingProfit.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Day-by-Day Sold — {monthLabel}
                </h4>
                {detailBrand.dailySales.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    No sticks sold in {monthLabel}.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                    {detailBrand.dailySales.map((d) => (
                      <div key={d.date} className="flex items-center justify-between px-3.5 py-2 text-xs">
                        <span className="font-medium text-slate-700">{formatDayLabel(d.date)}</span>
                        <div className="flex items-center gap-4">
                          <span className="font-bold text-slate-900">{d.sticks} pcs</span>
                          <span className="font-semibold text-slate-600 w-16 text-right">
                            ₹{d.revenue.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: BUY CIGARETTES (PURCHASE BILL + PHOTO + AUTO-TOTAL)      */}
      {/* ================================================================= */}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="w-full max-w-lg shadow-2xl rounded-2xl">
            <BuyCigaretteBillForm
              brands={(overview?.stocks || []).map((s) => ({
                menuItemId: s.menuItemId,
                name: s.name,
                sticksPerPacket: s.sticksPerPacket
              }))}
              todayIst={todayIst}
              selectedMonth={selectedMonth}
              mode="modal"
              onCancel={() => setShowPurchaseModal(false)}
              onSaved={async () => {
                setShowPurchaseModal(false);
                await loadOverview(true);
                onDataChanged?.();
              }}
            />
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 3: SINGLE BRAND STOCK AUDIT                                 */}
      {/* ================================================================= */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">Stock Audit — {adjustTarget.name}</h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjust} className="p-5 space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Boxes</label>
                  <input
                    type="number"
                    min="0"
                    value={adjPackets}
                    onChange={(e) => setAdjPackets(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Loose</label>
                  <input
                    type="number"
                    min="0"
                    value={adjLoose}
                    onChange={(e) => setAdjLoose(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Sticks/Box</label>
                  <input
                    type="number"
                    min="1"
                    value={adjPerPacket}
                    onChange={(e) => setAdjPerPacket(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500">
                New total = {(parseInt(adjPackets || '0', 10) || 0) * (parseInt(adjPerPacket || '10', 10) || 10) + (parseInt(adjLoose || '0', 10) || 0)} sticks
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Reason / Note</label>
                <input
                  type="text"
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  placeholder="Opening stock / Physical check"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdjust}
                  className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingAdjust ? 'Saving...' : 'Update Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 4: BILL PHOTO LIGHTBOX                                      */}
      {/* ================================================================= */}
      {photoPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/75 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Bill #{photoPreview.id} — ₹{photoPreview.totalAmount.toLocaleString('en-IN')}
                </h3>
                <p className="text-xs text-slate-500">{formatShortDate(photoPreview.purchaseDate)}</p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex justify-center max-h-[75vh] overflow-auto">
              <img
                src={photoPreview.billPhoto}
                alt="Cigarette Purchase Bill"
                className="max-w-full max-h-[68vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
