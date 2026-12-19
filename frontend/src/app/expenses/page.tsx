'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import {
  TrendingUp,
  TrendingDown,
  Calendar,
  RefreshCw,
  Loader2,
  Plus,
  Edit3,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Cigarette,
  ChevronDown,
  Copy,
  ArrowUpRight
} from 'lucide-react';
import { CigaretteStockTab } from '../../components/expenses/CigaretteStockTab';
import {
  BuyCigaretteBillForm,
  type CigaretteBrandOption
} from '../../components/expenses/BuyCigaretteBillForm';

interface BusinessExpenseItem {
  id: number;
  title: string;
  scope: 'monthly' | 'daily';
  category: string;
  quantity?: string | null;
  amount: number;
  expenseDate: string;
  monthKey: string;
  paymentMethod: string;
  note?: string | null;
  recordedBy: string;
}

interface ExpenseReportResponse {
  month: string;
  previousMonth: string;
  isMonthComplete: boolean;
  daysElapsed: number;
  daysInMonth: number;
  canCopyPreviousMonthlyBills: boolean;
  savedCategories?: {
    daily: string[];
    monthly: string[];
  };
  expenses: BusinessExpenseItem[];
  staffPayoutSummary: {
    total: number;
    salary: number;
    advance: number;
    drawerCash: number;
    count: number;
    entries: {
      id: number;
      empName: string;
      type: string;
      amount: number;
      paymentMethod: string;
      payoutDate: string;
      note?: string | null;
    }[];
  };
  sales: {
    totalSales: number;
    tableSales: number;
    cafeSales: number;
    drinksSales: number;
    cigarettesSales: number;
    otherSales: number;
    cashCollected: number;
    upiCollected: number;
    totalCollected: number;
  };
  summary: {
    monthlyBillsTotal: number;
    dailyPurchasesTotal: number;
    nonCigDailyPurchasesTotal: number;
    staffExpensesTotal: number;
    manualExpensesTotal: number;
    totalExpenses: number;
    operatingExpensesTotal: number;
    operatingNetProfit: number;
    operatingProfitPercent: number;
    netProfitOnSales: number;
    profitPercentOnSales: number;
    netCashProfit: number;
    profitPercentOnCollected: number;
  };
  cigarettes: {
    purchasedCost: number;
    soldRevenue: number;
    qtySold: number;
    cogsCost: number;
    earnedProfit: number;
    hasCogsData: boolean;
    earnedProfitPercentOnCost: number | null;
    earnedMarginOnSales: number | null;
    remainingStockSticks: number;
    remainingStockSaleValue: number;
    remainingStockCostValue: number;
    profit: number;
    cashNetProfit: number;
    profitPercentOnCost: number | null;
    marginOnSales: number | null;
    itemsSold: {
      name: string;
      quantity: number;
      revenue: number;
      cost?: number | null;
      profit?: number | null;
    }[];
  };
  categoryBreakdown: {
    category: string;
    scope: string;
    total: number;
    count: number;
  }[];
}

const DAILY_CATEGORIES = [
  'Milk',
  'Vegetables',
  'Kitchen',
  'Cleaning',
  'Cafe Stock',
  'Other'
];

const MONTHLY_CATEGORIES = [
  'Rent',
  'Electricity',
  'Water',
  'WiFi',
  'Staff Salary',
  'Maintenance',
  'Other'
];

function getCurrentIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = (monthKey || '').split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric'
  });
}

function formatShortDate(dateValue: string | Date): string {
  return new Date(dateValue).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function mergeCategories(defaults: string[], saved: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [...defaults, ...saved]) {
    const clean = (item || '').trim();
    if (!clean || clean.toLowerCase().includes('cigar')) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

interface CategoryComboboxProps {
  value: string;
  onChange: (val: string) => void;
  options: string[];
  placeholder?: string;
  inputClassName?: string;
}

function CategoryCombobox({
  value,
  onChange,
  options,
  placeholder = 'Type or choose item...',
  inputClassName = 'w-full pl-3.5 pr-9 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:border-slate-500 focus:outline-none'
}: CategoryComboboxProps) {
  const [open, setOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setIsTyping(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const trimmed = value.trim();
  const filteredOptions = isTyping && trimmed
    ? options.filter((opt) => opt.toLowerCase().includes(trimmed.toLowerCase()))
    : options;

  const hasExactMatch = trimmed
    ? options.some((opt) => opt.toLowerCase() === trimmed.toLowerCase())
    : true;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          type="text"
          value={value}
          onFocus={(e) => {
            setOpen(true);
            setIsTyping(false);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setIsTyping(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setIsTyping(false);
            } else if (e.key === 'Enter' && open && filteredOptions.length === 1) {
              e.preventDefault();
              onChange(filteredOptions[0]);
              setOpen(false);
              setIsTyping(false);
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={inputClassName}
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            setOpen((prev) => !prev);
            setIsTyping(false);
          }}
          aria-label="Toggle category list"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-lg max-h-56 overflow-y-auto py-1">
          {filteredOptions.map((opt) => {
            const isSelected = opt.toLowerCase() === trimmed.toLowerCase();
            return (
              <button
                key={opt}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(opt);
                  setOpen(false);
                  setIsTyping(false);
                }}
                className={`w-full text-left px-3.5 py-2 text-xs font-medium flex items-center justify-between cursor-pointer ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span>{opt}</span>
                {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
              </button>
            );
          })}

          {trimmed && !hasExactMatch && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(trimmed);
                setOpen(false);
                setIsTyping(false);
              }}
              className="w-full text-left px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50/70 hover:bg-blue-100 flex items-center gap-1.5 border-t border-slate-100 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Use &quot;{trimmed}&quot; (adds to list)</span>
            </button>
          )}

          {filteredOptions.length === 0 && !trimmed && (
            <div className="px-3.5 py-2 text-xs text-slate-400">Type to add a new item</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ExpensesAndProfitPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();

  const isAdmin = Boolean(user && ['owner', 'admin'].includes((user.role || '').toLowerCase()));
  const todayIst = getCurrentIstDate();

  const [selectedMonth, setSelectedMonth] = useState(todayIst.slice(0, 7));
  const [activeTab, setActiveTab] = useState<'expenses' | 'cigarettes'>('expenses');
  const [report, setReport] = useState<ExpenseReportResponse | null>(null);
  const [staffSavedCategories, setStaffSavedCategories] = useState<{ daily: string[]; monthly: string[] }>({
    daily: [],
    monthly: []
  });
  const [cigBrands, setCigBrands] = useState<CigaretteBrandOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Add Expense Form
  const [scope, setScope] = useState<'daily' | 'monthly'>('daily');
  const [category, setCategory] = useState('Milk');
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayIst);
  const [paymentMethod, setPaymentMethod] = useState('Drawer Cash');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitRef = useRef(false);

  // Filter for Right List
  const [listFilter, setListFilter] = useState<'all' | 'daily' | 'monthly' | 'cigarettes'>('all');
  const [copyingBills, setCopyingBills] = useState(false);

  // Edit Modal
  const [editingItem, setEditingItem] = useState<BusinessExpenseItem | null>(null);
  const [editScope, setEditScope] = useState<'daily' | 'monthly'>('daily');
  const [editCategory, setEditCategory] = useState('Milk');
  const [editQuantity, setEditQuantity] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editMethod, setEditMethod] = useState('Drawer Cash');
  const [editNote, setEditNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    }
  }, [authLoading, user, router]);

  const loadReport = async (silent = false) => {
    if (!user || !isAdmin) return;
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      const data = await api.get(`/expenses/report?month=${encodeURIComponent(selectedMonth)}`);
      setReport(data);
    } catch (err) {
      console.error('Failed to load expense report:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadStaffEntryData = async () => {
    if (!user || isAdmin) return;
    try {
      const [metaRes, brandsRes] = await Promise.all([
        api.get('/expenses/entry-meta'),
        api.get('/cigarettes/brands')
      ]);
      setStaffSavedCategories(metaRes?.savedCategories || { daily: [], monthly: [] });
      setCigBrands(Array.isArray(brandsRes?.brands) ? brandsRes.brands : []);
    } catch (err) {
      console.error('Failed to load expense form metadata:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      if (isAdmin) {
        loadReport(false);
      } else {
        loadStaffEntryData();
      }
    }
  }, [authLoading, user, isAdmin, selectedMonth]);

  const handleScopeChange = (nextScope: 'daily' | 'monthly') => {
    setScope(nextScope);
    if (nextScope === 'monthly') {
      setCategory('Rent');
      setPaymentMethod('UPI');
    } else {
      setCategory('Milk');
      setPaymentMethod('Drawer Cash');
    }
  };

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitRef.current || submitting) return;
    setFormError('');
    setFormSuccess('');

    const cleanCategory = category.trim();
    if (!cleanCategory) {
      setFormError('Please choose or type an item / category.');
      return;
    }

    const parsedAmt = parseFloat(amount);
    if (isNaN(parsedAmt) || parsedAmt <= 0) {
      setFormError('Please enter a valid amount greater than ₹0.');
      return;
    }

    submitRef.current = true;
    setSubmitting(true);
    try {
      const created = await api.post('/expenses', {
        title: cleanCategory,
        scope,
        category: cleanCategory,
        quantity: quantity.trim() || undefined,
        amount: parsedAmt,
        expenseDate,
        monthKey: expenseDate ? expenseDate.slice(0, 7) : selectedMonth,
        paymentMethod,
        note: note.trim() || undefined
      });
      setQuantity('');
      setAmount('');
      setNote('');
      setFormSuccess(`Saved ${created.category} (₹${created.amount.toLocaleString('en-IN')})`);
      setTimeout(() => setFormSuccess(''), 3500);
      if (isAdmin) {
        await loadReport(true);
      } else {
        await loadStaffEntryData();
      }
    } catch (err: any) {
      setFormError(err.message || 'Failed to save expense');
    } finally {
      submitRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCopyPreviousMonthlyBills = async () => {
    if (!report || copyingBills) return;
    setCopyingBills(true);
    try {
      await api.post('/expenses/copy-monthly', { targetMonth: selectedMonth });
      await loadReport(true);
    } catch (err: any) {
      alert(err.message || 'Failed to copy monthly bills');
    } finally {
      setCopyingBills(false);
    }
  };

  const openEditModal = (item: BusinessExpenseItem) => {
    setEditingItem(item);
    setEditScope(item.scope);
    setEditCategory(item.category || item.title);
    setEditQuantity(item.quantity || '');
    setEditAmount(String(item.amount));
    const dStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(item.expenseDate));
    setEditDate(dStr);
    setEditMethod(item.paymentMethod);
    setEditNote(item.note || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || savingEdit) return;
    const cleanCat = editCategory.trim();
    if (!cleanCat) return;
    try {
      setSavingEdit(true);
      await api.patch(`/expenses/${editingItem.id}`, {
        title: cleanCat,
        scope: editScope,
        category: cleanCat,
        quantity: editQuantity.trim() || null,
        amount: parseFloat(editAmount),
        expenseDate: editDate,
        paymentMethod: editMethod,
        note: editNote.trim() || null
      });
      setEditingItem(null);
      await loadReport(true);
    } catch (err: any) {
      alert(err.message || 'Failed to update expense');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (item: BusinessExpenseItem) => {
    if (!confirm(`Delete "${item.title}" (₹${item.amount.toLocaleString('en-IN')})?`)) return;
    try {
      await api.delete(`/expenses/${item.id}`);
      await loadReport(true);
    } catch (err: any) {
      alert(err.message || 'Failed to delete expense');
    }
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-7 h-7 animate-spin text-slate-500" />
      </div>
    );
  }

  const monthLabel = formatMonthLabel(selectedMonth);
  const dailyOptions = mergeCategories(
    DAILY_CATEGORIES,
    isAdmin ? report?.savedCategories?.daily : staffSavedCategories.daily
  );
  const monthlyOptions = mergeCategories(
    MONTHLY_CATEGORIES,
    isAdmin ? report?.savedCategories?.monthly : staffSavedCategories.monthly
  );
  const categoriesForScope = scope === 'daily' ? dailyOptions : monthlyOptions;
  const editCategoriesForScope = editScope === 'daily' ? dailyOptions : monthlyOptions;

  const filteredExpenses = (report?.expenses || []).filter((item) => {
    if (listFilter === 'daily') return item.scope === 'daily';
    if (listFilter === 'monthly') return item.scope === 'monthly';
    if (listFilter === 'cigarettes') return item.category.toLowerCase().includes('cigar');
    return true;
  });

  const isMonthComplete = report?.isMonthComplete ?? false;
  const netProfit = report?.summary.operatingNetProfit ?? report?.summary.netProfitOnSales ?? 0;
  const profitPct = report?.summary.operatingProfitPercent ?? report?.summary.profitPercentOnSales ?? 0;
  const isProfitable = netProfit >= 0;
  const showFinalLossState = isMonthComplete && !isProfitable;
  const cashNet = report?.summary.netCashProfit ?? 0;

  const cig = report?.cigarettes;
  const cigEarnedProfit = cig?.hasCogsData ? cig.earnedProfit : 0;
  const cigProfitable = cigEarnedProfit >= 0;

  const addExpenseCard = (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden h-fit">
      <div className="px-5 py-4 border-b border-slate-100 bg-slate-50">
        <h2 className="text-sm font-bold text-slate-900">Add Expense</h2>
        <p className="text-xs text-slate-500">Record daily cafe stock purchases or monthly bills.</p>
      </div>

      <div className="p-5 space-y-4">
        {/* Scope Toggle */}
        <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => handleScopeChange('daily')}
          className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
            scope === 'daily'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          Daily Expense
        </button>
        <button
          type="button"
          onClick={() => handleScopeChange('monthly')}
          className={`py-2 px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
            scope === 'monthly'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          Monthly Bill
        </button>
      </div>

      {formSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{formSuccess}</span>
        </div>
      )}

      {formError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmitExpense} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Category / Item
          </label>
          <CategoryCombobox
            value={category}
            onChange={setCategory}
            options={categoriesForScope}
            placeholder={
              scope === 'daily'
                ? 'Search or type item (e.g. Milk, Mayo)...'
                : 'Search or type bill (e.g. Rent, WiFi)...'
            }
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Quantity (optional)
            </label>
            <input
              type="text"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="e.g. 2 packets / 1 kg"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Amount (₹)
            </label>
            <input
              type="number"
              min="1"
              step="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 500"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Date
            </label>
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Paid From
            </label>
            <div className="relative">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full appearance-none pl-3 pr-8 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="Drawer Cash">Drawer Cash</option>
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Note (optional)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Little note (brand / shop / detail)"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 focus:border-slate-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span>{submitting ? 'Saving...' : 'Save Expense'}</span>
        </button>
      </form>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50/70 pb-12">
      {/* Clean Sticky Header & Tabs */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 pt-4 pb-3 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 font-display tracking-tight">
                  {isAdmin ? 'Expenses & Profit' : 'Expenses & Stock'}
                </h1>
                {!isAdmin && (
                  <p className="text-xs text-slate-500">
                    Add daily expenses or cigarette stock purchase bills
                  </p>
                )}
              </div>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                    className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none cursor-pointer"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => loadReport(true)}
                  disabled={refreshing}
                  className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                  title="Refresh"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>

          {isAdmin && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('expenses')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'expenses'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                <span>Expenses &amp; Profit</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('cigarettes')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                  activeTab === 'cigarettes'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                <Cigarette className="w-4 h-4" />
                <span>Cigarettes Stock &amp; Bills</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {!isAdmin ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {addExpenseCard}
            <BuyCigaretteBillForm
              brands={cigBrands}
              todayIst={todayIst}
              selectedMonth={selectedMonth}
              mode="card"
            />
          </div>
        ) : activeTab === 'cigarettes' ? (
          <CigaretteStockTab
            selectedMonth={selectedMonth}
            monthLabel={monthLabel}
            todayIst={todayIst}
            onDataChanged={() => loadReport(true)}
          />
        ) : (
        <>
        {/* Row 1: 4 Clean Monthly Numbers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <p className="text-xs text-slate-500 font-medium">Total Sales ({monthLabel})</p>
            <p className="text-xl font-black text-slate-900 mt-1">
              ₹{(report?.sales.totalSales || 0).toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Collected: ₹{(report?.sales.totalCollected || 0).toLocaleString('en-IN')}
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <p className="text-xs text-slate-500 font-medium">Total Expenses</p>
            <p className="text-xl font-black text-rose-700 mt-1">
              ₹{(report?.summary.totalExpenses || 0).toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Bills ₹{(report?.summary.monthlyBillsTotal || 0).toLocaleString('en-IN')} • Daily ₹{(report?.summary.dailyPurchasesTotal || 0).toLocaleString('en-IN')} • Staff ₹{(report?.summary.staffExpensesTotal || 0).toLocaleString('en-IN')}
            </p>
          </div>

          <div
            className={`p-4 rounded-2xl border ${
              isProfitable
                ? 'bg-emerald-50/70 border-emerald-200'
                : showFinalLossState
                  ? 'bg-rose-50/70 border-rose-200'
                  : 'bg-white border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p
                className={`text-xs font-semibold ${
                  isProfitable
                    ? 'text-emerald-800'
                    : showFinalLossState
                      ? 'text-rose-800'
                      : 'text-slate-500'
                }`}
              >
                {isProfitable
                  ? `Net Profit (${monthLabel})`
                  : showFinalLossState
                    ? `Net Loss (${monthLabel})`
                    : `Monthly P&L (${monthLabel})`}
              </p>
              {isProfitable || showFinalLossState ? (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                    isProfitable ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                  }`}
                >
                  {isProfitable ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                  {Math.abs(profitPct)}% {isProfitable ? 'Profit' : 'Loss'}
                </span>
              ) : (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                  Day {report?.daysElapsed ?? '—'}/{report?.daysInMonth ?? '—'}
                </span>
              )}
            </div>
            {isProfitable || showFinalLossState ? (
              <p className={`text-xl font-black mt-1 ${isProfitable ? 'text-emerald-900' : 'text-rose-900'}`}>
                {netProfit >= 0 ? '+' : '-'}₹{Math.abs(netProfit).toLocaleString('en-IN')}
              </p>
            ) : (
              <p className={`text-xl font-black mt-1 ${cashNet >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                {cashNet >= 0 ? '+' : '-'}₹{Math.abs(cashNet).toLocaleString('en-IN')}{' '}
                <span className="text-xs font-semibold text-slate-500">Cash Net</span>
              </p>
            )}
            <p
              className={`text-xs mt-1 ${
                isProfitable
                  ? 'text-emerald-700'
                  : showFinalLossState
                    ? 'text-rose-700'
                    : 'text-slate-500'
              }`}
            >
              {isProfitable || showFinalLossState
                ? `Cash Net: ${cashNet >= 0 ? '+' : '-'}₹${Math.abs(cashNet).toLocaleString('en-IN')}`
                : `Final P&L closes after ${monthLabel} ends`}
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500 font-medium flex items-center gap-1">
                <Cigarette className="w-3.5 h-3.5 text-slate-500" />
                Cigarettes Profit ({monthLabel})
              </p>
              {cig?.hasCogsData && cig.earnedProfitPercentOnCost !== null && cig.earnedProfitPercentOnCost !== undefined && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    cigProfitable
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {cig.earnedProfitPercentOnCost >= 0 ? '+' : ''}{cig.earnedProfitPercentOnCost}%
                </span>
              )}
            </div>
            <p className={`text-xl font-black mt-1 ${cigProfitable ? 'text-slate-900' : 'text-rose-700'}`}>
              {cig?.hasCogsData
                ? `${cigEarnedProfit >= 0 ? '+' : '-'}₹${Math.abs(cigEarnedProfit).toLocaleString('en-IN')}`
                : `₹0`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {cig?.hasCogsData
                ? `Sold ₹${(cig.soldRevenue || 0).toLocaleString('en-IN')} • Cost ₹${(cig.cogsCost || 0).toLocaleString('en-IN')}`
                : `Sold ₹${(cig?.soldRevenue || 0).toLocaleString('en-IN')} • Stock ₹${(cig?.remainingStockSaleValue || 0).toLocaleString('en-IN')}`}
            </p>
          </div>
        </div>

        {/* Row 2: Add Expense Form (Left) + Expense Log (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Add Expense */}
          <div className="lg:col-span-5">{addExpenseCard}</div>

          {/* Right: Month Expenses List */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Expenses — {monthLabel}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {filteredExpenses.length} entries recorded
                </p>
              </div>

              {report?.canCopyPreviousMonthlyBills && (
                <button
                  type="button"
                  onClick={handleCopyPreviousMonthlyBills}
                  disabled={copyingBills}
                  className="px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy {formatMonthLabel(report.previousMonth)} Monthly Bills</span>
                </button>
              )}
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'all', label: `All (₹${(report?.summary.manualExpensesTotal || 0).toLocaleString('en-IN')})` },
                { id: 'daily', label: `Daily (₹${(report?.summary.dailyPurchasesTotal || 0).toLocaleString('en-IN')})` },
                { id: 'monthly', label: `Monthly Bills (₹${(report?.summary.monthlyBillsTotal || 0).toLocaleString('en-IN')})` },
                { id: 'cigarettes', label: `Cigarettes (₹${(report?.cigarettes.purchasedCost || 0).toLocaleString('en-IN')})` }
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setListFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    listFilter === f.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Auto-synced Staff Expense Notice */}
            {(report?.staffPayoutSummary.total || 0) > 0 && listFilter === 'all' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900">
                    Staff Salaries &amp; Cash (Auto from Staff Management)
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Salary ₹{report!.staffPayoutSummary.salary.toLocaleString('en-IN')} • Advances ₹{report!.staffPayoutSummary.advance.toLocaleString('en-IN')} • Drawer Cash ₹{report!.staffPayoutSummary.drawerCash.toLocaleString('en-IN')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => router.push('/staff')}
                  className="text-xs font-bold text-slate-900 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <span>₹{report!.staffPayoutSummary.total.toLocaleString('en-IN')}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Expenses Entries */}
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1 flex-1">
              {loading ? (
                <div className="py-12 flex justify-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              ) : filteredExpenses.length === 0 ? (
                <div className="py-12 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                  No expenses logged in {monthLabel} for this filter.
                </div>
              ) : (
                filteredExpenses.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{item.category || item.title}</span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            item.scope === 'monthly'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {item.scope === 'monthly' ? 'Monthly Bill' : 'Daily'}
                        </span>
                        {item.quantity && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                            Qty: {item.quantity}
                          </span>
                        )}
                        <span className="text-xs text-slate-500">
                          {formatShortDate(item.expenseDate)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {item.paymentMethod}
                        {item.title && item.title !== item.category ? ` • ${item.title}` : ''}
                        {item.note ? ` • ${item.note}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-sm font-bold text-slate-900 mr-1">
                        ₹{item.amount.toLocaleString('en-IN')}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        title="Edit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        title="Delete"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Row 3: Monthly P&L Statement + Cigarettes Breakdown */}
        {report && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Monthly Profit & Loss Statement */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  Profit &amp; Loss Report — {monthLabel}
                </h2>
                {isProfitable || showFinalLossState ? (
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                      isProfitable
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {Math.abs(profitPct)}% {isProfitable ? 'Profit' : 'Loss'}
                  </span>
                ) : (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                    Provisional • Closes Month End
                  </span>
                )}
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Tables &amp; Games Sales</span>
                  <span className="font-semibold text-slate-900">₹{report.sales.tableSales.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Cafe &amp; Cold Drinks Sales</span>
                  <span className="font-semibold text-slate-900">
                    ₹{(report.sales.cafeSales + report.sales.drinksSales + report.sales.otherSales).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Cigarettes Sales</span>
                  <span className="font-semibold text-slate-900">₹{report.sales.cigarettesSales.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 font-bold text-slate-900 text-sm">
                  <span>Total Sales</span>
                  <span>₹{report.sales.totalSales.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Collected Money (Cash ₹{report.sales.cashCollected.toLocaleString('en-IN')} + UPI ₹{report.sales.upiCollected.toLocaleString('en-IN')})</span>
                  <span className="font-semibold text-slate-700">₹{report.sales.totalCollected.toLocaleString('en-IN')}</span>
                </div>

                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Monthly Bills (Rent, Light, Water, WiFi, etc.)</span>
                    <span className="font-semibold text-rose-700">- ₹{report.summary.monthlyBillsTotal.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Daily Purchases (Milk, Kitchen, etc.)</span>
                    <span className="font-semibold text-rose-700">- ₹{report.summary.nonCigDailyPurchasesTotal.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Cigarettes {report.cigarettes.hasCogsData ? '(Cost of Sold Sticks)' : '(Stock Bills)'}
                    </span>
                    <span className="font-semibold text-rose-700">
                      - ₹{(report.cigarettes.hasCogsData ? report.cigarettes.cogsCost : report.cigarettes.purchasedCost).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Staff Salaries &amp; Drawer Cash</span>
                    <span className="font-semibold text-rose-700">- ₹{report.summary.staffExpensesTotal.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
                  <div className="flex justify-between items-center text-sm font-black">
                    <span className={isProfitable ? 'text-emerald-800' : showFinalLossState ? 'text-rose-800' : 'text-slate-800'}>
                      {isProfitable
                        ? 'Monthly Profit'
                        : showFinalLossState
                          ? 'Monthly Loss'
                          : 'Month Balance (So Far)'}
                    </span>
                    <span className={isProfitable ? 'text-emerald-700' : showFinalLossState ? 'text-rose-700' : 'text-slate-900'}>
                      {netProfit >= 0 ? '+' : '-'}₹{Math.abs(netProfit).toLocaleString('en-IN')}
                      {(isProfitable || showFinalLossState) && (
                        <span className="ml-1 text-xs font-semibold">({Math.abs(profitPct)}%)</span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500">
                    <span>Cash Flow (Collected − Total Paid Out ₹{report.summary.totalExpenses.toLocaleString('en-IN')})</span>
                    <span className={`font-bold ${cashNet >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {cashNet >= 0 ? '+' : '-'}₹{Math.abs(cashNet).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Cigarettes Audit Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Cigarette className="w-4 h-4 text-slate-700" />
                  <span>Cigarettes Profit — {monthLabel}</span>
                </h2>
                {report.cigarettes.hasCogsData && report.cigarettes.earnedProfitPercentOnCost !== null ? (
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-lg ${
                      cigProfitable
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {report.cigarettes.earnedProfitPercentOnCost >= 0 ? '+' : ''}
                    {report.cigarettes.earnedProfitPercentOnCost}% on Cost
                  </span>
                ) : (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">
                    Stock: {report.cigarettes.remainingStockSticks} pcs
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">
                    Cigarettes Sold ({report.cigarettes.qtySold} pcs)
                  </span>
                  <span className="font-bold text-slate-900">
                    ₹{report.cigarettes.soldRevenue.toLocaleString('en-IN')}
                  </span>
                </div>
                {report.cigarettes.hasCogsData && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">Cost of Sold Cigarettes</span>
                    <span className="font-semibold text-slate-700">
                      ₹{report.cigarettes.cogsCost.toLocaleString('en-IN')}
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-sm">
                  <span className={cigProfitable ? 'text-emerald-800' : 'text-rose-800'}>
                    Earned Profit ({monthLabel})
                  </span>
                  <span className={cigProfitable ? 'text-emerald-700' : 'text-rose-700'}>
                    {report.cigarettes.hasCogsData ? (
                      <>
                        {report.cigarettes.earnedProfit >= 0 ? '+' : '-'}₹
                        {Math.abs(report.cigarettes.earnedProfit).toLocaleString('en-IN')}
                        {report.cigarettes.earnedMarginOnSales !== null && (
                          <span className="text-xs font-normal text-slate-500 ml-1">
                            ({report.cigarettes.earnedMarginOnSales}% margin)
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500 font-medium text-xs">No COGS recorded</span>
                    )}
                  </span>
                </div>
                <div className="pt-2 border-t border-slate-200/70 space-y-1.5 text-[11px] text-slate-500">
                  <div className="flex justify-between">
                    <span>Stock Purchased ({monthLabel})</span>
                    <span className="font-semibold text-slate-700">
                      ₹{report.cigarettes.purchasedCost.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Remaining Stock Value ({report.cigarettes.remainingStockSticks} pcs)</span>
                    <span className="font-semibold text-slate-700">
                      ₹{report.cigarettes.remainingStockSaleValue.toLocaleString('en-IN')}
                      {report.cigarettes.remainingStockCostValue > 0 && (
                        <span className="text-slate-400 font-normal ml-1">
                          (cost ₹{report.cigarettes.remainingStockCostValue.toLocaleString('en-IN')})
                        </span>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {report.cigarettes.itemsSold.length > 0 ? (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  <p className="text-xs font-semibold text-slate-500">Sold Items Breakdown</p>
                  {report.cigarettes.itemsSold.map((item) => (
                    <div
                      key={item.name}
                      className="flex justify-between items-center text-xs px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-100"
                    >
                      <span className="font-medium text-slate-800">
                        {item.name} × {item.quantity}
                      </span>
                      <span className="font-bold text-slate-900">
                        ₹{item.revenue.toLocaleString('en-IN')}
                        {item.profit !== null && item.profit !== undefined && (
                          <span
                            className={`ml-1.5 text-[11px] font-semibold ${
                              item.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            ({item.profit >= 0 ? '+' : '-'}₹{Math.abs(item.profit).toLocaleString('en-IN')})
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 pt-2">
                  No cigarette orders sold in {monthLabel} yet. Record cigarette stock purchases under &quot;Cigarettes&quot; to track profit %.
                </p>
              )}
            </div>
          </div>
        )}
        </>
        )}
      </div>

      {/* Edit Expense Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">Edit Expense</h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                <div className="relative">
                  <select
                    value={editScope}
                    onChange={(e) => setEditScope(e.target.value as 'daily' | 'monthly')}
                    className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
                  >
                    <option value="daily">Daily Expense</option>
                    <option value="monthly">Monthly Bill</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Category / Item</label>
                <CategoryCombobox
                  value={editCategory}
                  onChange={setEditCategory}
                  options={editCategoriesForScope}
                  inputClassName="w-full pl-3 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity (optional)</label>
                  <input
                    type="text"
                    value={editQuantity}
                    onChange={(e) => setEditQuantity(e.target.value)}
                    placeholder="e.g. 2 packets"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Paid From</label>
                  <div className="relative">
                    <select
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value)}
                      className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
                    >
                      <option value="Drawer Cash">Drawer Cash</option>
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Note</label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
