'use client';

import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { AddOrderModal } from '../../components/AddOrderModal';
import { RecordPaymentModal } from '../../components/RecordPaymentModal';
import { RegisterCustomerModal } from '../../components/RegisterCustomerModal';
import { VisitPaymentCloseModal } from '../../components/VisitPaymentCloseModal';
import { CustomerSettleBalanceModal } from '../../components/CustomerSettleBalanceModal';
import { TransferTableModal } from '../../components/TransferTableModal';
import { SplitTableModal } from '../../components/SplitTableModal';
import { RegisterWalkinModal } from '../../components/RegisterWalkinModal';
import { EditCustomerModal, EditableCustomerTarget } from '../../components/EditCustomerModal';
import { 
  Users, 
  Search, 
  UserPlus, 
  UserCheck,
  Phone, 
  Calendar, 
  Clock, 
  IndianRupee, 
  AlertCircle, 
  CheckCircle2, 
  ChevronDown, 
  ChevronLeft,
  ChevronRight, 
  ArrowLeft,
  Coffee,
  Gamepad2,
  Receipt,
  FileText,
  Loader2,
  Sparkles,
  Check,
  X,
  CreditCard,
  Play,
  Square,
  ArrowRightLeft,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  ArrowRight,
  Info,
  Trash2,
  Wallet,
  Coins,
  Banknote,
  QrCode,
  Pencil
} from 'lucide-react';

interface CustomerSummary {
  id: string | number;
  name: string;
  firstName: string;
  lastName?: string;
  phone: string;
  createdAt?: string;
  advanceBalance?: number;
}

interface VisitDetail {
  id: string;
  status: string;
  startTime: string;
  endTime?: string;
  totalBill: number;
  paidAmount?: number;
  visitPaid?: number;
  creditSettledAmount?: number;
  totalCollected?: number;
  balanceDue?: number;
  gameCost: number;
  menuCost: number;
  customAmount: number;
  customAmountNote?: string | null;
  paymentStatus: string;
  tablePlays: {
    id: string | number;
    gameType: string;
    tableName: string;
    playerCount: number;
    startTime: string;
    endTime?: string;
    cost: number;
    ratePerHour?: number;
  }[];
  orders: {
    id: number;
    name: string;
    category: string;
    price: number;
    quantity: number;
    total: number;
    createdAt: string;
  }[];
  payments: {
    id: number;
    amount: number;
    method: string;
    type?: string;
    createdAt: string;
  }[];
  udhars: {
    id: string | number;
    amount: number;
    status: string;
    createdAt: string;
  }[];
  creditRecords?: {
    id: string | number;
    amount: number;
    settledAmount: number;
    due: number;
    status: string;
    notes?: string | null;
    createdAt: string;
  }[];
}

interface DayTimeline {
  date: string;
  formattedDate: string;
  isToday: boolean;
  totalDayBill: number;
  totalDayPaid: number;
  dayUdharAdded: number;
  dayCreditAdded?: number;
  dayCreditSettled?: number;
  visits: VisitDetail[];
  creditSettlements?: {
    id: number;
    amount: number;
    method: string;
    timeStr: string;
    visitId: string | null;
    createdAt: string;
  }[];
}

interface DebtSettlementItem {
  id: number;
  amount: number;
  method: string;
  date: string;
  formattedDate: string;
  timeStr: string;
  visitId: string | null;
  visitNumber: number | null;
  context: string;
  createdAt: string;
}

interface UdharBreakdownItem {
  id: number | string;
  amount: number;
  settledAmount?: number;
  due?: number;
  date: string;
  formattedDate: string;
  timeStr: string;
  visitId?: string | null;
  sessionId: string | null;
  visitNumber: number | null;
  isManual: boolean;
  notes?: string | null;
  sessionTotal?: number | null;
  visitTotal?: number | null;
  sessionStatus?: string | null;
  visitStatus?: string | null;
}

interface LegacySessionItem {
  id: string;
  startTime: string;
  endTime?: string;
  status: string;
  staffUsername?: string;
  tablesTotal: number;
  itemsTotal: number;
  customAmount: number;
  totalBill: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: string;
  orders: {
    id: number;
    name: string;
    category?: string;
    price: number;
    quantity: number;
    total: number;
    createdAt?: string;
  }[];
  tablePlays: {
    id: string | number;
    tableName: string;
    gameType: string;
    playerCount: number;
    startTime: string;
    endTime?: string;
    cost: number;
    ratePerHour?: number;
    createdBy?: string;
  }[];
  payments: {
    id: number;
    amount: number;
    method: string;
    createdAt?: string;
  }[];
}

interface PassbookEntry {
  id: string;
  entryType: 'old_outstandings' | 'visit_bill' | 'payment' | 'wallet_deposit' | 'wallet_deduction' | 'refund' | 'manual_credit' | 'write_off';
  timestamp: string;
  dateStr: string;
  formattedDate: string;
  timeStr: string;
  title: string;
  subtitle: string;
  method: string | null;
  billAmount: number;
  paidAmount: number;
  walletDelta: number;
  runningDue: number;
  runningWallet: number;
  visitId: string | null;
  visitNumber: number | null;
  isUnpaid: boolean;
  unpaidAmount: number;
  statusLabel: string | null;
  details?: any;
}

interface Customer360Data {
  customer: {
    id: string | number;
    name: string;
    firstName: string;
    lastName?: string;
    phone: string;
    memberSince: string;
    totalVisits: number;
    totalLegacySessions?: number;
    lifetimeSpend: number;
    lifetimePaid: number;
    currentUdharDue: number;
    currentCreditDue?: number;
    unpaidLegacyDue?: number;
    unpaidTodayVisitsDue?: number;
    unpaidEarlierVisitsDue?: number;
    activeVisitsDue?: number;
    advanceBalance?: number;
    previousUdharDue?: number;
    previousCreditDue?: number;
    unpaidUdharsBreakdown?: UdharBreakdownItem[];
    unpaidCreditsBreakdown?: UdharBreakdownItem[];
    debtSettlementHistory?: DebtSettlementItem[];
    totalCreditSettledLifetime?: number;
  };
  passbook?: PassbookEntry[];
  timeline: DayTimeline[];
  legacySessions?: LegacySessionItem[];
}

// Dynamic live cost calculation for in-progress table plays
function getLivePlayCost(tp: {
  cost: number;
  startTime: string;
  endTime?: string;
  ratePerHour?: number;
  gameType?: string;
  playerCount?: number;
}): number {
  if (tp.endTime) {
    return tp.cost;
  }
  const durationMinutes = Math.max(0, (Date.now() - new Date(tp.startTime).getTime()) / 60000);
  if (durationMinutes < 1) {
    return 0;
  }
  let rate = tp.ratePerHour;
  if (!rate || rate <= 0) {
    if (tp.gameType === 'PS4') {
      const count = Math.max(1, Math.min(4, Math.floor(tp.playerCount || 1)));
      rate = count === 1 ? 80 : count === 2 ? 150 : 200;
    } else if (tp.gameType === 'MidSnooker') {
      rate = 220;
    } else {
      rate = 160;
    }
  }
  return Math.round((durationMinutes / 60) * rate);
}

function CustomerPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const PAGE_SIZE = 50;
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);

  const [customerData, setCustomerData] = useState<Customer360Data | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'today' | 'visits' | 'history' | 'legacy'>('today');
  const [visitsHistoryFilter, setVisitsHistoryFilter] = useState<'all' | 'unpaid'>('all');
  const [passbookFilter, setPassbookFilter] = useState<'all' | 'payments' | 'unpaid'>('all');
  const [expandedPassbookIds, setExpandedPassbookIds] = useState<Set<string>>(new Set());
  const [legacySearchTerm, setLegacySearchTerm] = useState('');
  const [expandedLegacyIds, setExpandedLegacyIds] = useState<Set<string>>(new Set());

  // Modals & Actions state
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showAddOrderModal, setShowAddOrderModal] = useState(false);
  const [showRecordPaymentModal, setShowRecordPaymentModal] = useState(false);
  const [paymentSessionTarget, setPaymentSessionTarget] = useState<{
    sessionId: string;
    maxAmount: number;
    title?: string;
  } | null>(null);
  const [showAssignTableModal, setShowAssignTableModal] = useState(false);
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [showUdharBreakdown, setShowUdharBreakdown] = useState(false);
  const [udharModalTab, setUdharModalTab] = useState<'balances' | 'history'>('balances');
  const [showRegisterWalkinModal, setShowRegisterWalkinModal] = useState(false);
  const [registerWalkinTarget, setRegisterWalkinTarget] = useState<any | null>(null);
  const [editCustomerTarget, setEditCustomerTarget] = useState<EditableCustomerTarget | null>(null);
  const [paymentCloseModal, setPaymentCloseModal] = useState<{
    open: boolean;
    mode: 'all' | 'visit' | 'full' | 'partial';
    visitId: string;
    visitTotal: number;
    previousCreditDue?: number;
    isClosedVisit?: boolean;
    isUnsettledWalkin?: boolean;
  } | null>(null);

  // Available floor tables for "+ Assign Table" modal
  const [floorTables, setFloorTables] = useState<any[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);
  const [assigningTableId, setAssigningTableId] = useState<number | null>(null);
  const assigningTableRef = useRef(false);
  const [ps4PlayerCount, setPs4PlayerCount] = useState<number>(1);
  const [assignTableSelected, setAssignTableSelected] = useState<any | null>(null);
  const [assignStartTimePreset, setAssignStartTimePreset] = useState<'now' | '-15m' | '-30m' | '-1h' | 'custom'>('now');
  const [assignCustomStartTime, setAssignCustomStartTime] = useState<string>('');
  const [assignDurationPreset, setAssignDurationPreset] = useState<'open' | '30m' | '1h' | '1.5h' | '2h' | 'custom'>('open');
  const [assignCustomEndTime, setAssignCustomEndTime] = useState<string>('');

  // Ending table play & deleting state
  const [endingPlayId, setEndingPlayId] = useState<string | number | null>(null);
  const [deletingPlayId, setDeletingPlayId] = useState<string | number | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<number | null>(null);
  const [settling, setSettling] = useState(false);
  const [closingVisit, setClosingVisit] = useState(false);

  // Advance payment & wallet deposit states
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceInputAmount, setAdvanceInputAmount] = useState('');
  const [advanceInputMethod, setAdvanceInputMethod] = useState<'Cash' | 'UPI'>('Cash');
  const [advanceNotes, setAdvanceNotes] = useState('');
  const [advanceSubmitting, setAdvanceSubmitting] = useState(false);
  const [applyingAdvanceBalance, setApplyingAdvanceBalance] = useState(false);
  const [closingWithSurplus, setClosingWithSurplus] = useState(false);

  // Custom Amount (extra visit charge + optional note) states
  const [showCustomAmountModal, setShowCustomAmountModal] = useState(false);
  const [customAmountInput, setCustomAmountInput] = useState('');
  const [customNoteInput, setCustomNoteInput] = useState('');
  const [customAmountSubmitting, setCustomAmountSubmitting] = useState(false);
  const [clearingCustomAmount, setClearingCustomAmount] = useState(false);
  const [customAmountError, setCustomAmountError] = useState('');

  // Table play Transfer & Split modal targets
  const [transferTargetPlay, setTransferTargetPlay] = useState<any | null>(null);
  const [splitTargetPlay, setSplitTargetPlay] = useState<any | null>(null);

  // Live timer tick for active plays (updates elapsed minutes and running cost in real time)
  const [timerTick, setTimerTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTimerTick(t => t + 1), 5000);
    return () => clearInterval(timer);
  }, []);

  // Ephemeral calculation for live table plays: calculated on click, appears for 1 second, then auto disappears
  const [flashCalculatedCosts, setFlashCalculatedCosts] = useState<Record<string | number, number>>({});
  const flashTimersRef = useRef<Record<string | number, NodeJS.Timeout>>({});

  const handleCalculatePlayCost = (tp: {
    id: string | number;
    startTime: string;
    ratePerHour?: number;
    gameType?: string;
    playerCount?: number;
  }) => {
    // Clear any active timeout for this play
    if (flashTimersRef.current[tp.id]) {
      clearTimeout(flashTimersRef.current[tp.id]);
    }

    // Calculate at the exact moment the button is clicked according to elapsed time
    const durationMinutes = Math.max(0, (Date.now() - new Date(tp.startTime).getTime()) / 60000);
    let rate = tp.ratePerHour;
    if (!rate || rate <= 0) {
      if (tp.gameType === 'PS4') {
        const count = Math.max(1, Math.min(4, Math.floor(tp.playerCount || 1)));
        rate = count === 1 ? 80 : count === 2 ? 150 : 200;
      } else if (tp.gameType === 'MidSnooker') {
        rate = 220;
      } else {
        rate = 160;
      }
    }
    const computedCost = durationMinutes < 1 ? 0 : Math.round((durationMinutes / 60) * rate);

    setFlashCalculatedCosts(prev => ({ ...prev, [tp.id]: computedCost }));

    // Auto disappear after 1 second
    flashTimersRef.current[tp.id] = setTimeout(() => {
      setFlashCalculatedCosts(prev => {
        const next = { ...prev };
        delete next[tp.id];
        return next;
      });
      delete flashTimersRef.current[tp.id];
    }, 1000);
  };

  useEffect(() => {
    return () => {
      Object.values(flashTimersRef.current).forEach(clearTimeout);
    };
  }, []);

  // Fetch paginated customers for directory (50 per page)
  const loadCustomers = async (q = '', pageNum = currentPage) => {
    try {
      setLoadingList(true);
      setListError(null);
      const params = new URLSearchParams({
        page: String(pageNum),
        limit: String(PAGE_SIZE)
      });
      if (q) params.set('q', q);
      const url = q ? `/customers/search?${params.toString()}` : `/customers?${params.toString()}`;
      const data = await api.get(url);
      if (data && Array.isArray(data.customers)) {
        setCustomers(data.customers);
        setTotalCustomers(Number(data.total) || data.customers.length);
        setTotalPages(Math.max(1, Number(data.totalPages) || 1));
        setCurrentPage(Math.max(1, Number(data.page) || pageNum));
      } else {
        const arr = Array.isArray(data) ? data : [];
        setCustomers(arr);
        setTotalCustomers(arr.length);
        setTotalPages(1);
      }
    } catch (err: any) {
      console.error('Failed to load customers:', err.message);
      setListError(err.message || 'Unable to load customers. Please check that the server and database are running.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadCustomers(searchQuery.trim(), currentPage);
  }, [searchQuery, currentPage]);

  // Read URL query parameter for phone or customer identifier
  useEffect(() => {
    const phoneParam = searchParams.get('phone') || searchParams.get('id');
    if (phoneParam) {
      setSelectedPhone(phoneParam);
      loadCustomerHistory(phoneParam);
    } else {
      setSelectedPhone(null);
      setCustomerData(null);
    }
  }, [searchParams]);

  // Load Customer 360 History
  const loadCustomerHistory = async (identifier: string) => {
    try {
      setLoadingProfile(true);
      setProfileError(null);
      const data = await api.get(`/customers/${encodeURIComponent(identifier)}/history`);
      setCustomerData(data);
    } catch (err: any) {
      console.error('Failed to load customer profile:', err.message);
      setCustomerData(null);
      setProfileError(err.message || 'Failed to load customer profile.');
    } finally {
      setLoadingProfile(false);
    }
  };

  // Load available floor tables for assigning
  const loadFloorTables = async () => {
    try {
      setLoadingTables(true);
      const data = await api.get('/tables');
      setFloorTables(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error('Failed to load tables:', err);
    } finally {
      setLoadingTables(false);
    }
  };

  // Helper to compute ISO start and end timestamps based on user selection
  const computeAssignTimes = () => {
    const now = new Date();
    let start = new Date(now);

    if (assignStartTimePreset === '-15m') {
      start = new Date(now.getTime() - 15 * 60000);
    } else if (assignStartTimePreset === '-30m') {
      start = new Date(now.getTime() - 30 * 60000);
    } else if (assignStartTimePreset === '-1h') {
      start = new Date(now.getTime() - 60 * 60000);
    } else if (assignStartTimePreset === 'custom' && assignCustomStartTime) {
      const [hh, mm] = assignCustomStartTime.split(':').map(Number);
      if (!isNaN(hh) && !isNaN(mm)) {
        start.setHours(hh, mm, 0, 0);
      }
    }

    let end: Date | null = null;
    let durationMins = 0;
    if (assignDurationPreset === '30m') {
      durationMins = 30;
      end = new Date(start.getTime() + 30 * 60000);
    } else if (assignDurationPreset === '1h') {
      durationMins = 60;
      end = new Date(start.getTime() + 60 * 60000);
    } else if (assignDurationPreset === '1.5h') {
      durationMins = 90;
      end = new Date(start.getTime() + 90 * 60000);
    } else if (assignDurationPreset === '2h') {
      durationMins = 120;
      end = new Date(start.getTime() + 120 * 60000);
    } else if (assignDurationPreset === 'custom' && assignCustomEndTime) {
      const [hh, mm] = assignCustomEndTime.split(':').map(Number);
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
      startTimeStr: assignStartTimePreset === 'now' ? undefined : start.toISOString(),
      endTimeStr: end ? end.toISOString() : undefined,
      durationMins
    };
  };

  // Assign Table to this Customer
  const handleAssignTableToCustomer = async (
    tableId: number,
    playerCount: number = 1,
    customStart?: string,
    customEnd?: string
  ) => {
    if (!customerData || assigningTableRef.current || assigningTableId !== null) return;
    assigningTableRef.current = true;
    try {
      setAssigningTableId(tableId);
      await api.post(`/tables/${tableId}/assign`, {
        customerId: customerData.customer.id,
        customerName: customerData.customer.name,
        customerPhone: customerData.customer.phone,
        playerCount,
        startTime: customStart || undefined,
        endTime: customEnd || undefined
      });
      setShowAssignTableModal(false);
      setAssignTableSelected(null);
      await loadCustomerHistory(customerData.customer.phone || String(customerData.customer.id));
    } catch (err: any) {
      alert(err.message || 'Failed to assign table');
      loadFloorTables();
    } finally {
      setAssigningTableId(null);
      assigningTableRef.current = false;
    }
  };

  // Stop active table play
  const handleStopTablePlay = async (sessionId: string, playId: string | number) => {
    if (!confirm('Are you sure you want to stop this table play and lock the cost to the bill?')) {
      return;
    }
    try {
      setEndingPlayId(playId);
      await api.post(`/visits/${sessionId}/table/end`, {
        tablePlayId: playId,
        endTime: new Date().toISOString()
      });
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to stop table play');
    } finally {
      setEndingPlayId(null);
    }
  };

  // Delete table play entry from visit
  const handleDeleteTablePlay = async (sessionId: string, playId: string | number) => {
    if (!confirm('Are you sure you want to delete this table play entry from this visit?')) {
      return;
    }
    try {
      setDeletingPlayId(playId);
      await api.delete(`/visits/${sessionId}/table-play/${playId}`);
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete table play entry');
    } finally {
      setDeletingPlayId(null);
    }
  };

  // Delete order item from visit
  const handleDeleteOrder = async (orderId: number) => {
    if (!confirm('Are you sure you want to remove this item from this visit?')) {
      return;
    }
    try {
      setDeletingOrderId(orderId);
      await api.delete(`/orders/${orderId}`);
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to remove order item');
    } finally {
      setDeletingOrderId(null);
    }
  };

  // Ensure active session for adding items
  const handleOpenAddOrder = async () => {
    if (!customerData) return;
    const activeVisit = customerData.timeline
      .flatMap(d => d.visits)
      .find(v => v.status === 'active');

    if (activeVisit) {
      setShowAddOrderModal(true);
    } else {
      // Create an active visit for this customer so items can be ordered
      try {
        await api.post('/visits', {
          ...(user?.username ? { staffUsername: user.username } : {}),
          customerId: customerData.customer.id,
          customerName: customerData.customer.name,
          customerPhone: customerData.customer.phone
        });
        if (selectedPhone) {
          await loadCustomerHistory(selectedPhone);
        }
        setShowAddOrderModal(true);
      } catch (err: any) {
        alert(err.message || 'Failed to open order visit');
      }
    }
  };

  // Settle all unpaid credit
  const handleSettleAllUdhar = async () => {
    if (!customerData) return;
    try {
      setSettling(true);
      const unpaidRecords = customerData.customer.unpaidCreditsBreakdown || customerData.customer.unpaidUdharsBreakdown || [];

      if (unpaidRecords.length > 0) {
        for (const u of unpaidRecords) {
          await api.post(`/credits/${u.id}/pay`, {});
        }
      } else {
        const unpaidUdhars = customerData.timeline
          .flatMap(d => d.visits)
          .flatMap(v => v.udhars || v.creditRecords)
          .filter(u => u.status === 'unpaid');

        for (const u of unpaidUdhars) {
          await api.post(`/credits/${u.id}/pay`, {});
        }
      }

      setShowSettleModal(false);
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to settle credit');
    } finally {
      setSettling(false);
    }
  };

  // Close active visit (with carry-forward prompt if unpaid)
  const handleCloseVisit = async (sessionId: string, unpaidAmount: number = 0, visitNum?: number) => {
    let confirmMsg = visitNum 
      ? `Complete and close Visit ${visitNum} for this customer?`
      : 'Complete and close this visit for this customer?';

    if (unpaidAmount > 0) {
      confirmMsg = `Close Visit ${visitNum || ''} without full payment?\n\nThe remaining unpaid balance of ₹${unpaidAmount.toFixed(2)} will be carried forward to the next visit / outstanding credit.`;
    }

    if (!confirm(confirmMsg)) {
      return;
    }
    try {
      setClosingVisit(true);
      await api.post(`/visits/${sessionId}/close`, {});
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to close visit');
    } finally {
      setClosingVisit(false);
    }
  };

  // Open Add Advance Modal
  const handleOpenAddAdvance = () => {
    if (!customerData) return;
    setAdvanceInputAmount('');
    setAdvanceInputMethod('Cash');
    setAdvanceNotes('');
    setShowAdvanceModal(true);
  };

  // Submit Upfront Advance Payment
  const handleSubmitAdvancePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerData) return;
    const numAmt = parseFloat(advanceInputAmount);
    if (isNaN(numAmt) || numAmt <= 0) {
      alert('Please enter a valid advance payment amount (greater than 0).');
      return;
    }

    try {
      setAdvanceSubmitting(true);
      // Check if an active visit already exists
      const currentActive = customerData.timeline
        .flatMap(d => d.visits)
        .find(v => v.status === 'active');

      if (!currentActive) {
        // Record advance deposit directly onto customer's pre-paid wallet (auto-settles any udhar first)
        await api.post(`/customers/${customerData.customer.id}/advance`, {
          amount: numAmt,
          method: advanceInputMethod,
          notes: advanceNotes || 'Pre-paid wallet deposit'
        });
      } else {
        // Record advance payment on active visit (auto-settles any past udhar first, remainder funds visit)
        await api.post(`/visits/${currentActive.id}/advance`, {
          amount: numAmt,
          method: advanceInputMethod,
          notes: advanceNotes || 'Upfront advance payment'
        });
      }

      setShowAdvanceModal(false);
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to record advance payment');
    } finally {
      setAdvanceSubmitting(false);
    }
  };

  // Apply available Customer Advance Balance (Wallet Deposit) to selected active visit
  const handleApplyAdvanceBalance = async () => {
    if (!customerData || !selectedVisit) return;
    try {
      setApplyingAdvanceBalance(true);
      await api.post(`/visits/${selectedVisit.id}/apply-advance-balance`, {});
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to apply advance balance');
    } finally {
      setApplyingAdvanceBalance(false);
    }
  };

  // Open Add Custom Amount Modal
  const handleOpenCustomAmount = () => {
    if (!customerData) return;
    setCustomAmountInput('');
    setCustomNoteInput('');
    setCustomAmountError('');
    setShowCustomAmountModal(true);
  };

  // Submit Custom Amount + Optional Note to active visit (creating one if needed)
  const handleSubmitCustomAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerData) return;

    const numAmt = Math.round(parseFloat(customAmountInput) * 100) / 100;
    if (isNaN(numAmt) || numAmt <= 0) {
      setCustomAmountError('Please enter a valid positive amount (greater than 0).');
      return;
    }

    try {
      setCustomAmountSubmitting(true);
      setCustomAmountError('');

      let targetVisitId = customerData.timeline
        .flatMap(d => d.visits)
        .find(v => v.status === 'active')?.id;

      if (!targetVisitId) {
        const createdVisit = await api.post('/visits', {
          ...(user?.username ? { staffUsername: user.username } : {}),
          customerId: customerData.customer.id,
          customerName: customerData.customer.name,
          customerPhone: customerData.customer.phone
        });
        targetVisitId = createdVisit?.id || createdVisit?.visit?.id;
      }

      if (!targetVisitId) {
        throw new Error('Could not resolve an active visit for this customer.');
      }

      await api.post(`/visits/${targetVisitId}/custom-amount`, {
        amount: numAmt,
        note: customNoteInput.trim() || undefined
      });

      setShowCustomAmountModal(false);
      setSelectedVisitId(targetVisitId);
      setActiveTab('today');
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      setCustomAmountError(err.message || 'Failed to add custom amount.');
    } finally {
      setCustomAmountSubmitting(false);
    }
  };

  // Clear Custom Amount on active visit
  const handleClearCustomAmount = async (visitId: string) => {
    if (!confirm('Remove the custom amount from this active visit?')) return;
    try {
      setClearingCustomAmount(true);
      await api.delete(`/visits/${visitId}/custom-amount`);
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to remove custom amount');
    } finally {
      setClearingCustomAmount(false);
    }
  };

  // Close active visit handling surplus advance (Change refund vs. Save to next visit wallet)
  const handleCloseVisitWithSurplus = async (sessionId: string, surplusAction: 'refund' | 'carry_forward', surplusAmount: number) => {
    const confirmMsg = surplusAction === 'refund'
      ? `Refund ₹${surplusAmount.toFixed(2)} cash change on the spot to ${customerData?.customer.name} and close this visit?`
      : `Save ₹${surplusAmount.toFixed(2)} surplus to ${customerData?.customer.name}'s wallet as pre-paid advance balance for their next visit and close this visit?`;

    if (!confirm(confirmMsg)) return;

    try {
      setClosingWithSurplus(true);
      await api.post(`/visits/${sessionId}/close`, {
        surplusAction,
        notes: surplusAction === 'refund'
          ? `Visit closed with on-the-spot cash change refund of ₹${surplusAmount.toFixed(2)}`
          : `Visit closed with ₹${surplusAmount.toFixed(2)} surplus credited to customer advance balance for next visit`
      });
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to close visit with surplus');
    } finally {
      setClosingWithSurplus(false);
    }
  };

  // Start a new visit for this customer (e.g. Visit 2, Visit 3)
  const [startingNewVisit, setStartingNewVisit] = useState(false);
  const handleStartNewVisit = async () => {
    if (!customerData) return;
    try {
      setStartingNewVisit(true);
      await api.post('/visits', {
        ...(user?.username ? { staffUsername: user.username } : {}),
        customerId: customerData.customer.id,
        customerName: customerData.customer.name,
        customerPhone: customerData.customer.phone
      });
      if (selectedPhone) {
        await loadCustomerHistory(selectedPhone);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to start new visit');
    } finally {
      setStartingNewVisit(false);
    }
  };

  // Helper to format local date YYYY-MM-DD
  const getLocalDateStr = (d: Date | string | number = new Date()): string => {
    const date = new Date(d);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Date selection state (defaults to today in local timezone)
  const todayStr = getLocalDateStr(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [selectedDateManuallyChanged, setSelectedDateManuallyChanged] = useState(false);

  // Calendar popover & month view state
  const [showDatePickerPopover, setShowDatePickerPopover] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date());
  const calendarPopoverRef = useRef<HTMLDivElement>(null);

  // Close calendar popover on click outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (calendarPopoverRef.current && !calendarPopoverRef.current.contains(event.target as Node)) {
        setShowDatePickerPopover(false);
      }
    };
    if (showDatePickerPopover) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [showDatePickerPopover]);

  // Map of visited dates for fast lookup & visual highlights
  const visitedDatesMap = useMemo(() => {
    const map = new Map<string, DayTimeline>();
    if (customerData?.timeline) {
      for (const day of customerData.timeline) {
        if (day.visits && day.visits.length > 0) {
          map.set(day.date, day);
        }
      }
    }
    return map;
  }, [customerData]);

  // Auto-sync selectedDate with active visit date or today from timeline
  useEffect(() => {
    if (customerData?.timeline && !selectedDateManuallyChanged) {
      // 1. If customer currently has an active running visit (even if started before midnight), prioritize showing that day
      const activeDay = customerData.timeline.find(d => d.visits.some(v => v.status === 'active'));
      if (activeDay) {
        setSelectedDate(activeDay.date);
        return;
      }

      // 2. Otherwise auto-sync with today if today has activity or exists
      const todayEntry = customerData.timeline.find(d => d.isToday || d.date === todayStr);
      if (todayEntry) {
        setSelectedDate(todayEntry.date);
        return;
      }

      // 3. Fallback to latest day in timeline if available
      if (customerData.timeline.length > 0) {
        setSelectedDate(customerData.timeline[0].date);
      }
    }
  }, [customerData, selectedDateManuallyChanged, todayStr]);

  const isViewingToday = selectedDate === todayStr;

  // Format date helper for human-readable display
  const formatDisplayDate = (dateStr: string) => {
    try {
      const [y, m, d] = dateStr.split('-').map(Number);
      if (y && m && d) {
        return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        });
      }
      return new Date(dateStr).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  };

  // Find day in timeline matching selected date
  const currentViewDay = customerData?.timeline?.find(d => 
    d.date === selectedDate || (isViewingToday && d.isToday)
  );
  const currentVisits = currentViewDay ? currentViewDay.visits : [];
  const activeVisit = currentVisits.find(v => v.status === 'active');
  const activeVisitIndex = activeVisit ? currentVisits.findIndex(v => v.id === activeVisit.id) : -1;
  const activeVisitNumber = activeVisitIndex >= 0 ? activeVisitIndex + 1 : currentVisits.length;

  // Multi-visit selection state: allows toggling between Visit 1, Visit 2, etc.
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);

  // Auto-select active visit if running, otherwise select the latest visit of the day
  useEffect(() => {
    if (currentVisits.length > 0) {
      const active = currentVisits.find(v => v.status === 'active');
      if (active) {
        setSelectedVisitId(active.id);
      } else if (!selectedVisitId || !currentVisits.some(v => v.id === selectedVisitId)) {
        setSelectedVisitId(currentVisits[currentVisits.length - 1].id);
      }
    } else {
      setSelectedVisitId(null);
    }
  }, [customerData, selectedDate]);

  const selectedVisit = (selectedVisitId ? currentVisits.find(v => v.id === selectedVisitId) : null)
    || activeVisit 
    || (currentVisits.length > 0 ? currentVisits[currentVisits.length - 1] : null);

  const selectedVisitIndex = selectedVisit ? currentVisits.findIndex(v => v.id === selectedVisit.id) : -1;
  const selectedVisitNumber = selectedVisitIndex >= 0 ? selectedVisitIndex + 1 : 1;
  const isSelectedVisitActive = selectedVisit?.status === 'active';
  const isSelectedVisitReadOnly = selectedVisit ? selectedVisit.status !== 'active' : false;

  // Items and tables for the selected visit
  const displayTablePlays = selectedVisit ? selectedVisit.tablePlays : [];
  const displayOrders = selectedVisit ? selectedVisit.orders : [];
  const displayCafeSubtotal = displayOrders.reduce((sum, o) => sum + o.total, 0);
  const displayGameSubtotal = displayTablePlays.reduce((sum, tp) => sum + getLivePlayCost(tp), 0);

  // Group orders by category for category-wise vertical bill lines (e.g. Cigarettes, Cafe, etc.)
  const ordersByCategory = displayOrders.reduce((acc: Record<string, number>, order) => {
    const rawCat = order.category && order.category.trim() ? order.category.trim() : 'Cafe Items';
    const cat = rawCat.charAt(0).toUpperCase() + rawCat.slice(1);
    acc[cat] = (acc[cat] || 0) + order.total;
    return acc;
  }, {});

  // Day-wide totals (across all visits on this date, including live running active visit)
  const getLiveVisitBill = (v: VisitDetail) => {
    if (v.status === 'active') {
      const tSum = (v.tablePlays || []).reduce((s, tp) => s + getLivePlayCost(tp), 0);
      const oSum = (v.orders || []).reduce((s, o) => s + (o.total || 0), 0);
      return Math.round((tSum + oSum + (v.customAmount || 0)) * 100) / 100;
    }
    return typeof v.totalBill === 'number' ? v.totalBill : 0;
  };

  const dayTotalBilled = Math.round(currentVisits.reduce((sum, v) => sum + getLiveVisitBill(v), 0) * 100) / 100;
  const dayTotalPaid = Math.round(currentVisits.reduce((sum, v) => {
    const directPaid = (v.payments || [])
      .filter(p => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
      .reduce((pSum, p) => pSum + (p.amount || 0), 0);
    if (v.status !== 'active' && typeof v.paidAmount === 'number') {
      return sum + Math.min(getLiveVisitBill(v), v.paidAmount);
    }
    return sum + Math.min(getLiveVisitBill(v), Math.max(0, directPaid));
  }, 0) * 100) / 100;
  const dayTotalRemaining = Math.max(0, Math.round((dayTotalBilled - dayTotalPaid) * 100) / 100);
  const dayGameSubtotal = currentVisits.flatMap(v => v.tablePlays).reduce((sum, tp) => sum + getLivePlayCost(tp), 0);
  const dayCafeSubtotal = currentVisits.flatMap(v => v.orders).reduce((sum, o) => sum + o.total, 0);
  const dayCustomSubtotal = currentVisits.reduce((sum, v) => sum + (v.customAmount || 0), 0);

  // Active visit bill & balance specifically for payment & closing
  const activeVisitTotalBilled = activeVisit ? activeVisit.totalBill : 0;
  const activeVisitTotalPaid = activeVisit ? activeVisit.payments.reduce((sum, p) => sum + p.amount, 0) : 0;
  const activeVisitBalanceDue = Math.max(0, activeVisitTotalBilled - activeVisitTotalPaid);

  // Selected visit bill & balance specifically for the selected visit
  // For active visit: computed dynamically from running tables and cafe orders
  // For closed visit: use the authoritative totals and balanceDue from the database
  const selectedVisitTotal = selectedVisit
    ? (isSelectedVisitActive 
        ? (displayCafeSubtotal + displayGameSubtotal + (selectedVisit.customAmount || 0)) 
        : (typeof selectedVisit.totalBill === 'number' ? selectedVisit.totalBill : (displayCafeSubtotal + displayGameSubtotal + (selectedVisit.customAmount || 0))))
    : 0;

  const selectedVisitPaid = selectedVisit
    ? (isSelectedVisitActive
        ? selectedVisit.payments
            .filter(p => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
            .reduce((sum, p) => sum + (p.amount || 0), 0)
        : (typeof selectedVisit.paidAmount === 'number'
            ? selectedVisit.paidAmount
            : selectedVisit.payments
                .filter(p => p.type !== 'credit_settlement' && p.type !== 'advance_deposit')
                .reduce((sum, p) => sum + (p.amount || 0), 0)))
    : 0;

  const selectedVisitBalanceDue = selectedVisit
    ? (isSelectedVisitActive
        ? Math.max(0, selectedVisitTotal - selectedVisitPaid)
        : (typeof selectedVisit.balanceDue === 'number'
            ? selectedVisit.balanceDue
            : Math.max(0, selectedVisitTotal - selectedVisitPaid)))
    : 0;

  const selectedVisitSurplusAdvance = isSelectedVisitActive
    ? Math.max(0, Math.round((selectedVisitPaid - selectedVisitTotal) * 100) / 100)
    : 0;

  const customerAdvanceWalletBalance = customerData?.customer?.advanceBalance || 0;

  // Unpaid balance from prior visits on this date (transferred forward into this visit)
  const priorVisitsTodayUnpaid = (isSelectedVisitActive && selectedVisitIndex > 0)
    ? currentVisits.slice(0, selectedVisitIndex).reduce((sum, pv) => {
        return sum + (typeof pv.balanceDue === 'number' ? pv.balanceDue : 0);
      }, 0)
    : 0;

  // Carried forward total into this visit from earlier visits
  const totalCarriedForwardToThisVisit = priorVisitsTodayUnpaid;
  const visitTotalPayable = selectedVisitTotal + totalCarriedForwardToThisVisit;
  const visitNetBalanceDue = Math.max(0, visitTotalPayable - selectedVisitPaid);

  // Outstanding Udhar from visits PRIOR to this selected visit:
  // - On a closed / historical visit: NEVER inject other visits' debts into this visit's receipt (0)
  // - On an active visit: ONLY include unpaid debts created strictly BEFORE this active visit started
  const selectedVisitPreviousCreditDue = isSelectedVisitActive
    ? (customerData?.customer?.unpaidCreditsBreakdown || [])
        .filter((cr: any) => {
          if (cr.visitId === selectedVisit?.id) return false;
          if (!cr.createdAt || !selectedVisit?.startTime) return true;
          return new Date(cr.createdAt).getTime() <= new Date(selectedVisit.startTime).getTime();
        })
        .reduce((sum: number, cr: any) => sum + (cr.due ?? (cr.amount - (cr.settledAmount || 0))), 0)
    : 0;

  const visitDueAfterWallet = Math.max(0, Math.round((selectedVisitBalanceDue - (isSelectedVisitActive ? customerAdvanceWalletBalance : 0)) * 100) / 100);
  const selectedVisitGrandTotal = Math.round((visitDueAfterWallet + selectedVisitPreviousCreditDue) * 100) / 100;

  // Previous Days Outstanding Credit (Udhar accumulated from prior visits)
  const previousDaysOutstanding = typeof customerData?.customer?.previousUdharDue === 'number'
    ? customerData.customer.previousUdharDue
    : Math.max(0, (customerData?.customer?.currentUdharDue || 0) - (currentViewDay?.dayUdharAdded || 0));

  // Grand Total of All Days (Day's Total + Previous Outstanding if positive)
  const grandTotalAllDays = dayTotalBilled + (previousDaysOutstanding > 0 ? previousDaysOutstanding : 0);

  // Final Net Balance to Collect Now
  const netBalanceDueNow = Math.max(0, grandTotalAllDays - dayTotalPaid);

  // Compute effective udhar breakdown list from backend or timeline
  const getUdharBreakdownList = (): UdharBreakdownItem[] => {
    if (!customerData) return [];

    // 1. If backend provided unpaidUdharsBreakdown, use it
    if (customerData.customer.unpaidUdharsBreakdown && customerData.customer.unpaidUdharsBreakdown.length > 0) {
      return customerData.customer.unpaidUdharsBreakdown;
    }

    // 2. Fallback / supplementary computation from timeline
    const list: UdharBreakdownItem[] = [];
    for (const day of customerData.timeline) {
      day.visits.forEach((v, idx) => {
        const vPaid = v.payments.reduce((sum, p) => sum + (p.amount || 0), 0);
        const vUnpaid = Math.max(0, v.totalBill - vPaid);
        if (vUnpaid > 0) {
          list.push({
            id: v.id,
            amount: vUnpaid,
            date: day.date,
            formattedDate: day.formattedDate,
            timeStr: new Date(v.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            sessionId: v.id,
            visitNumber: idx + 1,
            isManual: false,
            sessionTotal: v.totalBill,
            sessionStatus: v.status
          });
        }
      });
    }
    return list;
  };

  // Jump from Udhar split directly into that older day's visit workflow
  const handleJumpToUdharVisit = (entry: { date: string; visitId?: string | null }) => {
    setSelectedDate(entry.date);
    setSelectedDateManuallyChanged(true);
    if (entry.visitId) {
      setSelectedVisitId(entry.visitId);
    }
    setActiveTab('today');
    setShowUdharBreakdown(false);

    setTimeout(() => {
      const visitEl = document.getElementById('selected-visit-container');
      if (visitEl) {
        visitEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 150);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans overflow-x-hidden">

      {/* TOP BAR */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 shadow-sm sticky top-14 md:top-0 z-30">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap min-w-0">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2 rounded-xl border border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors flex items-center gap-1.5 text-xs font-bold"
              title="Return to Floor Plan"
            >
              <ArrowLeft className="w-4 h-4 text-slate-500" />
              <span>Back to Floor Plan</span>
            </button>

            {selectedPhone && (
              <button
                onClick={() => {
                  setSelectedPhone(null);
                  router.push('/customers');
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-semibold"
              >
                All Customers Directory
              </button>
            )}

            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-slate-900 font-display">
                  {selectedPhone && customerData ? customerData.customer.name : 'Customer Accounts & Profiles'}
                </h1>
                {customerData && (
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-mono text-slate-500 bg-slate-100 border border-slate-200">
                    {customerData.customer.phone.startsWith('WALK-') ? `Walk-in #${customerData.customer.id}` : `#CUST-${String(customerData.customer.id).padStart(3, '0')}`}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedPhone && (
              <button
                onClick={() => loadCustomerHistory(selectedPhone)}
                className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-bold flex items-center gap-1"
                title="Refresh customer data"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh</span>
              </button>
            )}

            <button
              onClick={() => setShowRegisterModal(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 transition-all"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register New Customer</span>
            </button>
          </div>
        </div>
      </div>

      {/* VIEW 1: DEDICATED CUSTOMER PROFILE (NO LEFT SIDEBAR!) */}
      {selectedPhone ? (
        <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
          {loadingProfile ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 flex flex-col items-center justify-center text-slate-400 space-y-3 shadow-xs">
              <Loader2 className="w-6 h-6 animate-spin text-slate-600" />
              <p className="text-xs font-semibold">Loading dedicated customer account...</p>
            </div>
          ) : profileError ? (
            <div className="bg-rose-50 rounded-2xl border border-rose-200 p-8 text-center space-y-3 shadow-xs">
              <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-bold text-rose-900">Unable to load customer account</p>
                <p className="text-xs text-rose-700">{profileError}</p>
              </div>
              <button
                type="button"
                onClick={() => selectedPhone && loadCustomerHistory(selectedPhone)}
                className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : !customerData ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center text-slate-500 text-xs shadow-xs">
              Customer profile not found.
            </div>
          ) : (
            <>
              {/* Customer Identity & Executive KPI Row */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center font-black text-xl shadow-md font-display">
                      {customerData.customer.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h2 className="text-xl font-bold text-slate-900 font-display">
                          {customerData.customer.name}
                        </h2>
                        <button
                          type="button"
                          onClick={() => setEditCustomerTarget({
                            id: customerData.customer.id,
                            name: customerData.customer.name,
                            firstName: customerData.customer.firstName,
                            lastName: customerData.customer.lastName,
                            phone: customerData.customer.phone,
                          })}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                          title="Edit customer details or delete customer"
                          aria-label="Edit customer details"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {customerData.customer.phone.startsWith('WALK-') ? (
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                              Walk-in #{customerData.customer.id}
                            </span>
                            <button
                              type="button"
                              onClick={() => setRegisterWalkinTarget(customerData.customer)}
                              className="text-xs font-semibold text-slate-900 hover:text-blue-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2.5 py-0.5 rounded-md transition-colors cursor-pointer"
                            >
                              + Add Phone
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] font-mono text-slate-400">
                            #CUST-{String(customerData.customer.id).padStart(3, '0')}
                          </span>
                        )}
                        {customerAdvanceWalletBalance > 0 && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs font-mono">
                            <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Advance Balance: ₹{customerAdvanceWalletBalance.toFixed(2)}</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 font-medium mt-1.5 flex-wrap">
                        <span className="flex items-center gap-1.5 font-mono">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span>{customerData.customer.phone.startsWith('WALK-') ? 'Walk-in (No Phone)' : customerData.customer.phone}</span>
                        </span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {customerData.customer.phone.startsWith('WALK-') ? 'First visit ' : 'Member since '}
                          {new Date(customerData.customer.memberSince).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                        <span>•</span>
                        <span>{customerData.customer.totalVisits} Lifetime Visits</span>
                        <span>•</span>

                        {/* CALENDAR DATE SELECTOR */}
                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Interactive Date Picker with Custom Calendar Popover */}
                          <div className="relative" ref={calendarPopoverRef}>
                            <button
                              type="button"
                              onClick={() => {
                                if (!showDatePickerPopover) {
                                  try {
                                    const [y, m] = (selectedDate || todayStr).split('-').map(Number);
                                    if (y && m) setCalendarMonth(new Date(y, m - 1, 1));
                                  } catch {}
                                }
                                setShowDatePickerPopover((v) => !v);
                              }}
                              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 hover:border-blue-500 text-slate-800 text-xs font-bold cursor-pointer shadow-2xs transition-all group"
                              title="Click to choose a visit date from the calendar"
                            >
                              <Calendar className="w-3.5 h-3.5 text-blue-600 group-hover:scale-110 transition-transform" />
                              <span>Date: <strong className="text-slate-900 font-black">{formatDisplayDate(selectedDate)}</strong></span>
                              {isViewingToday ? (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] bg-emerald-100 text-emerald-800 font-mono font-bold">
                                  Today
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] bg-blue-100 text-blue-800 font-mono font-bold">
                                  Visited Date
                                </span>
                              )}
                              <ChevronDown className={`w-3 h-3 text-slate-400 group-hover:text-slate-700 transition-transform ${showDatePickerPopover ? 'rotate-180' : ''}`} />
                            </button>

                            {/* Calendar Popover (Only Visited Dates are Active) */}
                            {showDatePickerPopover && (
                              <div className="absolute top-full left-0 mt-2 z-50 bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 w-72 sm:w-80 space-y-3 animate-in fade-in zoom-in-95 duration-100">
                                {/* Month Navigation Header */}
                                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer"
                                    title="Previous Month"
                                  >
                                    <ChevronLeft className="w-4 h-4" />
                                  </button>

                                  <div className="text-center">
                                    <span className="text-xs font-extrabold text-slate-900 font-display">
                                      {calendarMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer"
                                    title="Next Month"
                                  >
                                    <ChevronRight className="w-4 h-4" />
                                  </button>
                                </div>

                                {/* Month Days Grid & Footer */}
                                {(() => {
                                  const calYear = calendarMonth.getFullYear();
                                  const calMonth = calendarMonth.getMonth();
                                  const firstDayOfWeek = new Date(calYear, calMonth, 1).getDay();
                                  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
                                  const calMonthName = calendarMonth.toLocaleDateString('en-IN', { month: 'long' });
                                  const currentMonthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, '0')}`;

                                  let currentMonthVisitsCount = 0;
                                  let currentMonthVisitedDatesCount = 0;

                                   visitedDatesMap.forEach((dayData, dateStr) => {
                                     if (dateStr.startsWith(currentMonthPrefix)) {
                                       currentMonthVisitedDatesCount++;
                                       currentMonthVisitsCount += (dayData.visits?.length || 0);
                                     }
                                   });

                                  return (
                                    <>
                                      <div className="space-y-2">
                                        {/* Weekday headers */}
                                        <div className="grid grid-cols-7 gap-1 text-center">
                                          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((dayName) => (
                                            <span key={dayName} className="text-[10px] font-bold text-slate-400 font-mono uppercase">
                                              {dayName}
                                            </span>
                                          ))}
                                        </div>

                                        {/* Days grid */}
                                        <div className="grid grid-cols-7 gap-1">
                                          {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                                            <div key={`blank-${idx}`} className="w-8 h-8 sm:w-9 sm:h-9" />
                                          ))}

                                          {Array.from({ length: daysInMonth }).map((_, idx) => {
                                            const dayNum = idx + 1;
                                            const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                                            const hasVisited = visitedDatesMap.has(dateStr);
                                            const isToday = dateStr === todayStr;
                                            const isSelected = dateStr === selectedDate;
                                            const dayTimeline = visitedDatesMap.get(dateStr);
                                            const visitsCount = dayTimeline?.visits?.length || 0;
                                            const isEnabled = hasVisited || isToday;

                                            if (!isEnabled) {
                                              return (
                                                <div
                                                  key={dateStr}
                                                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-xs text-slate-300 bg-slate-50/40 select-none cursor-not-allowed"
                                                  title="No visits on this date"
                                                >
                                                  {dayNum}
                                                </div>
                                              );
                                            }

                                            return (
                                              <button
                                                key={dateStr}
                                                type="button"
                                                onClick={() => {
                                                  setSelectedDate(dateStr);
                                                  setSelectedDateManuallyChanged(true);
                                                  setActiveTab('today');
                                                  setShowDatePickerPopover(false);
                                                }}
                                                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex flex-col items-center justify-center text-xs transition-all cursor-pointer relative ${
                                                  isSelected
                                                    ? 'bg-slate-900 text-white font-black shadow-xs ring-2 ring-slate-900 ring-offset-1 z-10'
                                                    : hasVisited
                                                    ? 'bg-blue-50 text-blue-900 font-bold border border-blue-200 hover:bg-blue-100 hover:border-blue-400'
                                                    : 'border border-dashed border-emerald-400 text-emerald-800 hover:bg-emerald-50 font-bold'
                                                }`}
                                                title={
                                                  hasVisited
                                                    ? `${visitsCount} visit${visitsCount > 1 ? 's' : ''} on ${formatDisplayDate(dateStr)}`
                                                    : 'Today (No visits recorded yet)'
                                                }
                                              >
                                                <span className="leading-none">{dayNum}</span>
                                                {hasVisited && (
                                                  <span
                                                    className={`w-1 h-1 rounded-full mt-0.5 ${
                                                      isSelected ? 'bg-blue-400' : 'bg-blue-600'
                                                    }`}
                                                  />
                                                )}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>

                                      {/* Popover Legend with Month-wise visit count */}
                                      <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[10px]">
                                        <div className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-blue-600 inline-block"></span>
                                          <span className="font-semibold text-slate-700">
                                            {currentMonthVisitsCount > 0
                                              ? `${currentMonthVisitsCount} visit${currentMonthVisitsCount !== 1 ? 's' : ''} in ${calMonthName}`
                                              : `0 visits in ${calMonthName}`}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-1 text-slate-400">
                                          <span className="w-2 h-2 rounded-sm bg-slate-100 border border-slate-200 inline-block"></span>
                                          <span>Disabled (No Visit)</span>
                                        </div>
                                      </div>
                                    </>
                                  );
                                })()}
                              </div>
                            )}
                          </div>

                          {/* Reset to Today Button */}
                          {!isViewingToday && (
                            <button
                              onClick={() => {
                                setSelectedDate(todayStr);
                                setSelectedDateManuallyChanged(false);
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 border border-blue-200 shadow-2xs"
                              title="Reset view back to today"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset to Today</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4 Clean Customer KPI Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Card 1: Total Outstanding (Includes Visits + Legacy Old Outstandings) */}
                  {(() => {
                    const totalOutstanding = customerData.customer.currentUdharDue || 0;
                    const legDue = customerData.customer.unpaidLegacyDue || 0;
                    const todayDue = customerData.customer.unpaidTodayVisitsDue || 0;
                    const earlierDue = customerData.customer.unpaidEarlierVisitsDue || 0;
                    const liveOpenDue = customerData.customer.activeVisitsDue ?? 0;

                    return (
                      <div className={`p-4 rounded-xl border flex flex-col justify-between ${
                        totalOutstanding > 0
                          ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                          : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      }`}>
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider font-mono">
                              Total Outstanding
                            </span>
                            {legDue > 0 && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200 font-mono whitespace-nowrap">
                                Incl. Legacy
                              </span>
                            )}
                          </div>

                          <span className={`text-xl font-black mt-1 block font-display ${
                            totalOutstanding > 0 ? 'text-rose-700' : 'text-emerald-700'
                          }`}>
                            ₹{totalOutstanding.toFixed(2)}
                          </span>

                          {totalOutstanding > 0 && (
                            <p className="text-[10px] text-rose-800/80 font-mono mt-1 leading-snug">
                              {[
                                todayDue > 0 ? `Today: ₹${todayDue.toFixed(0)}` : null,
                                earlierDue > 0 ? `Earlier Visits: ₹${earlierDue.toFixed(0)}` : null,
                                legDue > 0 ? `Old Outstandings: ₹${legDue.toFixed(0)}` : null,
                              ].filter(Boolean).join(' • ') || 'Recorded pending credit'}
                            </p>
                          )}

                          {liveOpenDue > 0 && (
                            <p className="text-[10px] text-blue-700 font-mono font-semibold mt-1">
                              + ₹{liveOpenDue.toFixed(0)} live open visit
                            </p>
                          )}

                          {customerAdvanceWalletBalance > 0 && (
                            <div className="mt-1.5 pt-1 border-t border-emerald-200/60 flex items-center justify-between text-[10px] text-emerald-800 font-mono font-bold">
                              <span>Wallet Deposit:</span>
                              <span>+₹{customerAdvanceWalletBalance.toFixed(2)}</span>
                            </div>
                          )}
                        </div>

                        {totalOutstanding > 0 ? (
                          <div className="mt-2.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setShowSettleModal(true)}
                              className="flex-1 py-1.5 px-2.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-[10px] font-bold shadow-2xs transition-all text-center cursor-pointer whitespace-nowrap"
                            >
                              Collect Payment →
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPassbookFilter('unpaid');
                                setActiveTab('history');
                              }}
                              className="py-1.5 px-2.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300/80 rounded-lg text-[10px] font-bold transition-all text-center cursor-pointer whitespace-nowrap"
                              title="See all unpaid bills and Old Outstandings in Passbook"
                            >
                              Unpaid List
                            </button>
                          </div>
                        ) : (
                          <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] text-emerald-700 font-bold">
                              ✓ All Clear
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPassbookFilter('all');
                                setActiveTab('history');
                              }}
                              className="text-[10px] text-emerald-700 hover:underline font-bold cursor-pointer flex items-center gap-1"
                            >
                              <span>View Passbook →</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Card 2: Today's Totals (Sum of all visits today / selected date) */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">
                          {isViewingToday ? "Today's Totals" : `Totals (${formatDisplayDate(selectedDate)})`}
                        </span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {currentVisits.length} {currentVisits.length === 1 ? 'Visit' : 'Visits'}
                        </span>
                      </div>
                      <span className="text-xl font-extrabold text-slate-900 mt-1 block font-display">
                        ₹{dayTotalBilled.toFixed(2)}
                      </span>
                      <div className="mt-1 flex items-center gap-2 text-[10px] font-mono font-semibold flex-wrap">
                        <span className="text-emerald-700">Paid: ₹{dayTotalPaid.toFixed(0)}</span>
                        {dayTotalRemaining > 0 && (
                          <span className="text-rose-700">• Pending: ₹{dayTotalRemaining.toFixed(0)}</span>
                        )}
                      </div>
                    </div>
                    <span className="text-[10px] text-slate-400 font-semibold mt-2 block font-mono">
                      Tables ₹{dayGameSubtotal.toFixed(0)} • Items ₹{dayCafeSubtotal.toFixed(0)}{dayCustomSubtotal !== 0 ? ` • Custom ₹${dayCustomSubtotal.toFixed(0)}` : ''}
                    </span>
                  </div>

                  {/* Card 3: Lifetime Summary */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block font-mono">
                        Overall Account
                      </span>
                      <span className="text-xl font-extrabold text-slate-900 mt-1 block font-display">
                        ₹{(customerData.customer.lifetimeSpend || 0).toFixed(2)}
                      </span>
                      <span className="text-[10px] text-emerald-700 font-mono font-semibold mt-1 block">
                        Total Paid: ₹{(customerData.customer.lifetimePaid || 0).toFixed(2)}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-semibold mt-2 block">
                      LifetimeSpend (all sessions &amp; credit)
                    </span>
                  </div>

                  {/* Card 4: Total Visits */}
                  <div className="p-4 rounded-xl bg-slate-900 text-white flex flex-col justify-between shadow-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-mono">
                        Visit History
                      </span>
                      <span className="text-xl font-black text-white mt-1 block font-display">
                        {(customerData.customer.totalVisits || 0) + (customerData.legacySessions?.length || 0)}{' '}
                        {(customerData.customer.totalVisits || 0) + (customerData.legacySessions?.length || 0) === 1 ? 'Visit' : 'Visits'}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-300 font-medium mt-2 block">
                      <button
                        type="button"
                        onClick={() => setActiveTab('visits')}
                        className="text-slate-200 hover:text-white hover:underline font-bold cursor-pointer text-left"
                      >
                        View Day-wise History →
                      </button>
                    </span>
                  </div>
                </div>
              </div>

              {/* View Switcher Tabs & Quick Action Buttons */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    onClick={() => setActiveTab('today')}
                    className={`h-7 px-2.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      activeTab === 'today'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>
                      {isViewingToday
                        ? "Today's Activity"
                        : `Activity (${formatDisplayDate(selectedDate)})`}
                    </span>
                  </button>

                  <button
                    onClick={() => setActiveTab('visits')}
                    className={`h-7 px-2.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      activeTab === 'visits'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Calendar className="w-3 h-3 shrink-0" />
                    <span>Visits History</span>
                    {((customerData.customer.totalVisits || 0) + (customerData.legacySessions?.length || 0)) > 0 && (
                      <span className={`px-1.5 py-0 rounded-full text-[9px] font-mono font-bold ${
                        activeTab === 'visits' ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {(customerData.customer.totalVisits || 0) + (customerData.legacySessions?.length || 0)}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => setActiveTab('history')}
                    className={`h-7 px-2.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      activeTab === 'history'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Receipt className="w-3 h-3 shrink-0" />
                    <span>Passbook</span>
                    {(customerData.passbook?.length || customerData.customer.totalVisits) > 0 && (
                      <span className={`px-1.5 py-0 rounded-full text-[9px] font-mono font-bold ${
                        activeTab === 'history' ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {customerData.passbook?.length ?? customerData.customer.totalVisits}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => setActiveTab('legacy')}
                    className={`h-7 px-2.5 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                      activeTab === 'legacy'
                        ? 'bg-purple-900 text-white shadow-xs'
                        : 'bg-white border border-purple-200 text-purple-700 hover:bg-purple-50 hover:text-purple-900'
                    }`}
                  >
                    <FileText className="w-3 h-3 text-purple-400 shrink-0" />
                    <span>Past Sessions</span>
                    {customerData.legacySessions && customerData.legacySessions.length > 0 && (
                      <span className={`px-1.5 py-0 rounded-full text-[9px] font-mono font-bold ${
                        activeTab === 'legacy' ? 'bg-purple-800 text-purple-200' : 'bg-purple-100 text-purple-800'
                      }`}>
                        {customerData.legacySessions.length}
                      </span>
                    )}
                  </button>
                </div>

                {/* Direct Action Buttons (Compact, Uniform Width & Height, Single Line) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0">
                  <button
                    onClick={handleOpenAddAdvance}
                    className="w-full h-7 px-2 bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer whitespace-nowrap"
                    title="Record upfront advance payment / deposit from customer"
                  >
                    <Coins className="w-3 h-3 text-emerald-200 shrink-0" />
                    <span>+ Advance</span>
                  </button>

                  <button
                    onClick={() => {
                      loadFloorTables();
                      setAssignTableSelected(null);
                      setAssignStartTimePreset('now');
                      setAssignCustomStartTime('');
                      setAssignDurationPreset('open');
                      setAssignCustomEndTime('');
                      setPs4PlayerCount(1);
                      setShowAssignTableModal(true);
                    }}
                    className="w-full h-7 px-2 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>Assign Table</span>
                  </button>

                  <button
                    onClick={handleOpenAddOrder}
                    className="w-full h-7 px-2 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3 text-white shrink-0" />
                    <span>Add Item</span>
                  </button>

                  <button
                    onClick={handleOpenCustomAmount}
                    className="w-full h-7 px-2 bg-amber-600 hover:bg-amber-500 active:scale-95 text-white rounded-lg text-[10px] font-bold flex items-center justify-center gap-1 shadow-xs transition-all cursor-pointer whitespace-nowrap"
                    title="Add a custom charge with optional note to this visit"
                  >
                    <Plus className="w-3 h-3 text-amber-100 shrink-0" />
                    <span>Add Custom Amount</span>
                  </button>
                </div>
              </div>

              {/* TAB 1: TABLES, CAFE ORDERS & BILL SUMMARY */}
              {activeTab === 'today' && (
                <div className="space-y-6">

                  {/* SECONDARY VISIT SWITCHER (Only shown when there are 2+ visits on this date) */}
                  {currentVisits.length > 1 && (
                    <div className="flex items-center gap-2 px-1 flex-wrap">
                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider font-mono mr-1">
                        Switch Visit:
                      </span>
                      {currentVisits.map((v, idx) => {
                        const vNum = idx + 1;
                        const isSelected = selectedVisit?.id === v.id;
                        const startTimeStr = new Date(v.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const isQuickSale = v.id?.startsWith('QS_');

                        return (
                          <button
                            key={v.id}
                            onClick={() => setSelectedVisitId(v.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                              isSelected
                                ? 'bg-slate-900 text-white shadow-xs'
                                : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            <span>{isQuickSale ? `Quick Sale` : `Visit ${vNum}`}</span>
                            <span className={`text-[10px] font-mono ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                              ({startTimeStr})
                            </span>
                            {!v.endTime ? (
                              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-emerald-500 text-white font-mono font-bold">
                                Open
                              </span>
                            ) : isQuickSale ? (
                              <span className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold ${isSelected ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}>
                                Counter
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* ====================================================================== */}
                  {/* SINGLE BIG SECTION: SELECTED VISIT ACTIVITY & VISIT BILL SUMMARY       */}
                  {/* ====================================================================== */}
                  {selectedVisit ? (
                    <div id="selected-visit-container" className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden space-y-0 scroll-mt-24">
                      
                      {/* VISIT HEADER STRIP: Title, Status Badge, Timestamps */}
                      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-slate-700">
                        <div className="flex items-center gap-2.5">
                          <span className="font-extrabold text-slate-900 font-display text-base">
                            {selectedVisit.id?.startsWith('QS_') ? 'Quick Sale (Counter Order)' : `Visit ${selectedVisitNumber} Activity`}
                          </span>
                          {!selectedVisit.endTime ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono">
                              Open
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700 font-mono">
                              Closed
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 font-mono text-xs text-slate-600 flex-wrap">
                          <span>Started: <strong className="text-slate-900">{new Date(selectedVisit.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong></span>
                          {selectedVisit.endTime ? (
                            <>
                              <span>•</span>
                              <span>
                                Closed: <strong className="text-slate-900">{new Date(selectedVisit.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                                {getLocalDateStr(selectedVisit.startTime) !== getLocalDateStr(selectedVisit.endTime) && (
                                  <span className="ml-1 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded font-sans font-bold">
                                    Next Day (+1d)
                                  </span>
                                )}
                              </span>
                              <span>•</span>
                              <span>Duration: <strong className="text-slate-900">{Math.max(1, Math.round((new Date(selectedVisit.endTime).getTime() - new Date(selectedVisit.startTime).getTime()) / 60000))} mins</strong></span>
                            </>
                          ) : (
                            <>
                              <span>•</span>
                              <span className="text-emerald-700 font-bold font-sans">In Progress</span>
                              {getLocalDateStr(selectedVisit.startTime) !== todayStr && (
                                <span className="text-[10px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded font-sans font-bold">
                                  Running across midnight
                                </span>
                              )}
                            </>
                          )}
                          {!isSelectedVisitActive && activeVisit && (
                            <button
                              onClick={() => setSelectedVisitId(activeVisit.id)}
                              className="text-blue-600 hover:text-blue-800 hover:underline font-bold font-sans ml-1 text-xs"
                            >
                              Switch to Live Visit →
                            </button>
                          )}
                        </div>
                      </div>

                      {/* VISIT INTERNAL CONTENT (Side-by-Side: Tables on Left, Items on Right, and Compact Bill) */}
                      <div className="p-5 space-y-4">

                        {/* SIDE BY SIDE: Tables on Left, Orders/Items on Right */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">

                          {/* LEFT COLUMN: TABLE ASSIGNED / FLOOR TABLES */}
                          <div className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-3">
                            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80">
                              <div>
                                <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                                  <Gamepad2 className="w-4 h-4 text-blue-600" />
                                  <span>Assigned Tables — Visit {selectedVisitNumber}</span>
                                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-mono text-xs font-bold">
                                    ₹{displayGameSubtotal.toFixed(2)}
                                  </span>
                                </h3>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {isSelectedVisitReadOnly
                                    ? `Tables played in Visit ${selectedVisitNumber} (Archive)`
                                    : `Billiard, snooker & gaming stations`}
                                </p>
                              </div>
                            </div>

                            {displayTablePlays.length === 0 ? (
                              <div className="py-7 text-center text-slate-400 text-xs bg-white rounded-xl border border-dashed border-slate-200">
                                <p>No tables currently playing for <strong>{customerData.customer.name}</strong>.</p>
                                <p className="text-[11px] text-slate-400 mt-1">Use the <strong>[+ Assign Table]</strong> button above to start a station.</p>
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                {displayTablePlays.map((tp) => {
                                  const isLive = !tp.endTime;
                                  const elapsedMins = Math.max(
                                    0,
                                    Math.floor((Date.now() - new Date(tp.startTime).getTime()) / (1000 * 60))
                                  );

                                  return (
                                    <div
                                      key={tp.id}
                                      className={`p-3 rounded-xl border transition-all flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 ${
                                        isLive
                                          ? 'bg-blue-50/70 border-blue-200 shadow-2xs'
                                          : 'bg-white border-slate-200 hover:border-slate-300'
                                      }`}
                                    >
                                      {/* Left Info: Table Name, Status Badge, Timestamps */}
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <h4 className="font-bold text-sm text-slate-900">{tp.tableName}</h4>
                                          {isLive ? (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 animate-pulse font-mono">
                                              ● Running Now
                                            </span>
                                          ) : (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-mono">
                                              Completed
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                                          Started: <strong className="text-slate-800">{new Date(tp.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
                                          {tp.endTime ? (
                                            <>
                                              {` · Ended: ${new Date(tp.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                                              {getLocalDateStr(tp.startTime) !== getLocalDateStr(tp.endTime) && (
                                                <span className="ml-1 text-[10px] text-amber-700 font-sans font-bold">
                                                  (+1d)
                                                </span>
                                              )}
                                            </>
                                          ) : (
                                            getLocalDateStr(tp.startTime) !== todayStr && (
                                              <span className="ml-1 text-[10px] text-blue-700 font-sans font-bold">
                                                (Overnight)
                                              </span>
                                            )
                                          )}
                                        </p>
                                      </div>

                                      {/* Right Info & Actions: Cost, Duration, Stop (if live), Trash Icon */}
                                      <div className="flex items-center gap-3 shrink-0">
                                        <div className="text-right">
                                          {isLive ? (
                                            <div className="flex flex-col items-end">
                                              {/* Prominent Live Timer */}
                                              <div className="flex items-center gap-1.5 text-sm font-extrabold font-mono text-blue-900 bg-blue-100/60 px-2 py-0.5 rounded-md border border-blue-200/60">
                                                <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                                <span>
                                                  {elapsedMins >= 60
                                                    ? `${Math.floor(elapsedMins / 60)}h ${elapsedMins % 60}m`
                                                    : `${elapsedMins} mins`}
                                                </span>
                                              </div>

                                              {/* On-Demand Calculate Button & 1-Second Ephemeral Amount */}
                                              <div className="flex items-center justify-end gap-1.5 mt-1 min-h-[22px]">
                                                {flashCalculatedCosts[tp.id] !== undefined && (
                                                  <span className="font-mono text-xs font-black text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-md border border-emerald-300 shadow-2xs animate-in fade-in zoom-in-95 duration-100">
                                                    ₹{flashCalculatedCosts[tp.id].toFixed(2)}
                                                  </span>
                                                )}
                                                <button
                                                  type="button"
                                                  onClick={() => handleCalculatePlayCost(tp)}
                                                  className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-800 border border-slate-200 hover:border-blue-300 text-[10px] font-bold font-mono transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                                                  title="Calculate and show current accrued amount"
                                                >
                                                  <span>Show Amount</span>
                                                </button>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="flex flex-col items-end">
                                              <span className="text-base font-extrabold text-slate-900 font-display block leading-tight">
                                                ₹{tp.cost ? tp.cost.toFixed(2) : getLivePlayCost(tp).toFixed(2)}
                                              </span>
                                              <span className="text-[10px] text-slate-400 font-mono">
                                                {Math.max(1, Math.round((new Date(tp.endTime!).getTime() - new Date(tp.startTime).getTime()) / 60000))} mins
                                              </span>
                                            </div>
                                          )}
                                        </div>

                                        {isLive && isSelectedVisitActive && selectedVisit && (
                                          <button
                                            onClick={() => handleStopTablePlay(selectedVisit.id, tp.id)}
                                            disabled={endingPlayId === tp.id}
                                            className="px-2.5 py-1 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold flex items-center gap-1 shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
                                            title="Stop Table Play"
                                          >
                                            <Square className="w-3 h-3 fill-white" />
                                            <span className="hidden sm:inline">{endingPlayId === tp.id ? 'Stopping...' : 'Stop'}</span>
                                          </button>
                                        )}

                                        {/* Transfer Table to Another Player (Loser Pays) */}
                                        {isSelectedVisitActive && (
                                          <button
                                            onClick={() => setTransferTargetPlay(tp)}
                                            className="p-1.5 text-slate-400 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors cursor-pointer"
                                            title="Transfer Table Charge to Co-Player (Loser Pays)"
                                          >
                                            <ArrowRightLeft className="w-4 h-4" />
                                          </button>
                                        )}

                                        {/* Split Table Bill with Co-Players */}
                                        {isSelectedVisitActive && (
                                          <button
                                            onClick={() => setSplitTargetPlay(tp)}
                                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                            title="Split Table Bill with Co-Players"
                                          >
                                            <Users className="w-4 h-4" />
                                          </button>
                                        )}

                                        {/* Compact Delete Table Button - Active Visits Only */}
                                        {isSelectedVisitActive && (
                                          <button
                                            onClick={() => handleDeleteTablePlay(selectedVisit.id, tp.id)}
                                            disabled={deletingPlayId === tp.id}
                                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                            title="Delete Table Entry"
                                          >
                                            {deletingPlayId === tp.id ? (
                                              <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                                            ) : (
                                              <Trash2 className="w-4 h-4" />
                                            )}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* RIGHT COLUMN: ITEMS / CAFE ORDERS */}
                          <div className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-3">
                            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200/80">
                              <div>
                                <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                                  <Coffee className="w-4 h-4 text-amber-700" />
                                  <span>Items Ordered — Visit {selectedVisitNumber}</span>
                                  <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-mono text-xs font-bold">
                                    ₹{displayCafeSubtotal.toFixed(2)}
                                  </span>
                                </h3>
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {isSelectedVisitReadOnly
                                    ? `Items logged during Visit ${selectedVisitNumber} (Archive)`
                                    : `Drinks, snacks, and food logged to Visit ${selectedVisitNumber}`}
                                </p>
                              </div>
                            </div>

                            {displayOrders.length === 0 ? (
                              <div className="py-7 text-center text-slate-400 text-xs bg-white rounded-xl border border-dashed border-slate-200">
                                <p>No items ordered yet for <strong>{customerData.customer.name}</strong>.</p>
                                <p className="text-[11px] text-slate-400 mt-1">Use the <strong>[+ Add Item / Order]</strong> button above to add drinks or snacks.</p>
                              </div>
                            ) : (
                              <div className="bg-white rounded-xl border border-slate-200/80 overflow-x-auto">
                                <table className="w-full text-xs text-left">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold text-slate-500 uppercase tracking-wider font-mono">
                                      <th className="py-2.5 px-3">Item</th>
                                      <th className="py-2.5 px-2.5 text-right">Qty</th>
                                      <th className="py-2.5 px-2.5 text-right">Price</th>
                                      <th className="py-2.5 px-2.5 text-right">Total</th>
                                      <th className="py-2.5 px-2.5 text-right">Time</th>
                                      {isSelectedVisitActive && (
                                        <th className="py-2.5 px-2 text-center w-8"></th>
                                      )}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {displayOrders.map((order) => (
                                      <tr key={order.id} className="hover:bg-slate-50 font-medium">
                                        <td className="py-2.5 px-3 font-bold text-slate-900">{order.name}</td>
                                        <td className="py-2.5 px-2.5 text-right font-mono font-bold">{order.quantity}</td>
                                        <td className="py-2.5 px-2.5 text-right font-mono text-slate-500">₹{order.price.toFixed(2)}</td>
                                        <td className="py-2.5 px-2.5 text-right font-mono font-bold text-slate-900">₹{order.total.toFixed(2)}</td>
                                        <td className="py-2.5 px-2.5 text-right text-[10px] text-slate-400 font-mono">
                                          {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </td>
                                        {isSelectedVisitActive && (
                                          <td className="py-2.5 px-2 text-center">
                                            <button
                                              onClick={() => handleDeleteOrder(order.id)}
                                              disabled={deletingOrderId === order.id}
                                              title="Remove this item"
                                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </td>
                                        )}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>

                        </div>

                        {/* COMPACT BILL SUMMARY FOR THIS VISIT */}
                        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                            <div className="flex items-center gap-2">
                              <Receipt className="w-4 h-4 text-slate-700" />
                              <h3 className="text-sm font-bold text-slate-900 font-display">
                                Bill Summary — Visit {selectedVisitNumber}
                              </h3>
                            </div>

                            {/* Paid or Not Paid Status Badge */}
                            {selectedVisitTotal === 0 ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 font-mono">
                                ₹0.00
                              </span>
                            ) : selectedVisitBalanceDue === 0 ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono">
                                ✓ Paid in Full
                              </span>
                            ) : selectedVisitPaid > 0 ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 font-mono">
                                ● Partially Paid (₹{selectedVisitPaid.toFixed(2)} Paid • ₹{selectedVisitBalanceDue.toFixed(2)} Remaining)
                              </span>
                            ) : !isSelectedVisitActive ? (
                              selectedVisit.paymentStatus === 'unsettled' ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 font-mono">
                                  ● Unsettled at Cutoff (Due ₹{selectedVisitBalanceDue.toFixed(2)})
                                </span>
                              ) : selectedVisit.paymentStatus === 'loss' ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                                  ● Walk-in Loss
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200 font-mono">
                                  ● Unpaid (Due ₹{selectedVisitBalanceDue.toFixed(2)})
                                </span>
                              )
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 font-mono">
                                ● Running Tab (Due ₹{selectedVisitBalanceDue.toFixed(2)})
                              </span>
                            )}
                          </div>

                          {/* SINGLE-COLUMN ITEMIZED RECEIPT BREAKDOWN */}
                          {(() => {
                            const customerCreditDue = selectedVisitPreviousCreditDue;
                            const grandTotalCollectible = selectedVisitGrandTotal;
                            const isWalletCoveringVisit = isSelectedVisitActive && customerAdvanceWalletBalance >= selectedVisitBalanceDue;

                            return (
                              <div className="space-y-1.5 py-1 text-xs">
                                {/* 1. Tables Total */}
                                <div className="flex items-center justify-between py-1 text-slate-600 border-b border-slate-100">
                                  <span>Tables / Gaming Total:</span>
                                  <span className="font-mono font-bold text-slate-900">₹{displayGameSubtotal.toFixed(2)}</span>
                                </div>

                                {/* 2. Items / Cafe Orders Total */}
                                <div className="flex items-center justify-between py-1 text-slate-600 border-b border-slate-100">
                                  <span>Items / Cafe Orders Total:</span>
                                  <span className="font-mono font-bold text-slate-900">₹{displayCafeSubtotal.toFixed(2)}</span>
                                </div>

                                {/* 2b. Custom Amount (with optional small-font note) */}
                                {(selectedVisit.customAmount || 0) !== 0 && (
                                  <div className="flex items-start justify-between py-1 text-slate-600 border-b border-slate-100 gap-3">
                                    <div className="min-w-0">
                                      <span>Custom Amount:</span>
                                      {selectedVisit.customAmountNote && (
                                        <p className="text-[10px] text-slate-400 font-normal leading-snug mt-0.5 break-words">
                                          Note: {selectedVisit.customAmountNote}
                                        </p>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="font-mono font-bold text-slate-900">
                                        ₹{(selectedVisit.customAmount || 0).toFixed(2)}
                                      </span>
                                      {isSelectedVisitActive && (
                                        <button
                                          type="button"
                                          onClick={() => handleClearCustomAmount(selectedVisit.id)}
                                          disabled={clearingCustomAmount}
                                          title="Remove custom amount"
                                          className="p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                )}

                                {/* 3. Current Visit Bill */}
                                <div className="flex items-center justify-between py-1.5 text-slate-900 font-bold border-b border-slate-100">
                                  <span>Current Visit Bill:</span>
                                  <span className="font-mono text-sm font-extrabold text-slate-900">₹{selectedVisitTotal.toFixed(2)}</span>
                                </div>

                                {/* 4. Amount Paid */}
                                {selectedVisitPaid > 0 && (
                                  <div className="flex items-center justify-between py-1 text-emerald-700 font-bold border-b border-slate-100">
                                    <span>{isSelectedVisitActive ? 'Advance Paid Today:' : 'Amount Paid:'}</span>
                                    <span className="font-mono text-sm font-extrabold text-emerald-700">-₹{selectedVisitPaid.toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 4c. Paid towards Past Credit Settlement */}
                                {Boolean(selectedVisit?.creditSettledAmount && selectedVisit.creditSettledAmount > 0) && (
                                  <div className="flex items-center justify-between py-1 text-blue-700 font-semibold border-b border-slate-100">
                                    <span>Paid towards Past Credit (Debt):</span>
                                    <span className="font-mono text-sm font-bold text-blue-700">₹{selectedVisit.creditSettledAmount.toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 4d. Total Cash/UPI Collected at Counter */}
                                {Boolean(selectedVisit?.creditSettledAmount && selectedVisit.creditSettledAmount > 0) && (
                                  <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-blue-50/70 text-blue-900 font-bold border border-blue-200">
                                    <span className="text-xs">Total Collected at Counter:</span>
                                    <span className="font-mono text-sm font-black text-blue-900">₹{((selectedVisitPaid || 0) + (selectedVisit.creditSettledAmount || 0)).toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 4e. Available Wallet Deposit Auto-deducted on close */}
                                {isSelectedVisitActive && customerAdvanceWalletBalance > 0 && selectedVisitBalanceDue > 0 && (
                                  <div className="flex items-center justify-between py-1 text-emerald-700 font-medium border-b border-slate-100 text-xs">
                                    <span className="flex items-center gap-1">
                                      <Wallet className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Pre-paid Wallet (Auto-deducted on close):</span>
                                    </span>
                                    <span className="font-mono font-bold text-emerald-700">-₹{Math.min(selectedVisitBalanceDue, customerAdvanceWalletBalance).toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 4b. Surplus Advance (Change Due to Customer) */}
                                {selectedVisitSurplusAdvance > 0 && (
                                  <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                                    <span className="flex items-center gap-1.5">
                                      <Coins className="w-4 h-4 text-amber-600" />
                                      <span>Surplus Advance (Change Due):</span>
                                    </span>
                                    <span className="font-mono text-sm font-black text-amber-700">₹{selectedVisitSurplusAdvance.toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 5. Remaining for this visit */}
                                {!isSelectedVisitActive && selectedVisitBalanceDue === 0 ? (
                                  <div className="flex items-center justify-between py-1 text-emerald-700 font-semibold border-b border-slate-100">
                                    <span>Visit Balance:</span>
                                    <span className="font-mono text-sm font-bold text-emerald-700">₹0.00 (Paid in Full)</span>
                                  </div>
                                ) : (selectedVisitPaid > 0 && selectedVisitSurplusAdvance === 0) ? (
                                  <div className="flex items-center justify-between py-1 text-slate-700 font-semibold border-b border-slate-100">
                                    <span>Remaining Visit Bill:</span>
                                    <span className="font-mono text-sm font-bold text-slate-900">₹{selectedVisitBalanceDue.toFixed(2)}</span>
                                  </div>
                                ) : null}

                                {/* 6. Previous Credit (ONLY shown for active visit when customer owes past credit from prior visits) */}
                                {isSelectedVisitActive && customerCreditDue > 0 && (
                                  <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900">
                                    <span className="font-medium">+ Previous Outstanding Credit:</span>
                                    <span className="font-mono text-sm font-bold text-amber-900">+₹{customerCreditDue.toFixed(2)}</span>
                                  </div>
                                )}

                                {/* 7. Final Grand Total Row */}
                                <div className="flex items-center justify-between py-2.5 px-3 bg-slate-50 rounded-xl border border-slate-200 mt-2">
                                  <div className="flex flex-col">
                                    <span className="text-[11px] font-bold uppercase tracking-wider font-mono text-slate-600">
                                      {!isSelectedVisitActive && selectedVisitBalanceDue === 0
                                        ? "Final Balance:"
                                        : !isSelectedVisitActive
                                        ? "Unpaid Balance (Recorded to Credit):"
                                        : selectedVisitSurplusAdvance > 0
                                        ? "Surplus Change Due to Customer:"
                                        : (isSelectedVisitActive && isWalletCoveringVisit && customerCreditDue > 0)
                                        ? "Total to Collect (Outstanding Credit):"
                                        : (isSelectedVisitActive && customerCreditDue > 0)
                                        ? "Total to Collect (Visit + Credit):"
                                        : (isSelectedVisitActive && isWalletCoveringVisit)
                                        ? "Total to Collect:"
                                        : selectedVisitBalanceDue > 0
                                        ? "Remaining Balance to Pay:"
                                        : "Final Balance:"}
                                    </span>
                                    {selectedVisitSurplusAdvance > 0 ? (
                                      <span className="text-[11px] text-amber-700 font-mono mt-0.5">
                                        ₹{selectedVisitPaid.toFixed(2)} advance paid - ₹{selectedVisitTotal.toFixed(2)} bill
                                      </span>
                                    ) : (isSelectedVisitActive && isWalletCoveringVisit && customerCreditDue > 0) ? (
                                      <span className="text-[11px] text-slate-500 font-mono mt-0.5">
                                        ₹{customerCreditDue.toFixed(2)} previous credit (Visit bill ₹{selectedVisitBalanceDue.toFixed(2)} covered by wallet)
                                      </span>
                                    ) : (isSelectedVisitActive && customerCreditDue > 0) ? (
                                      <span className="text-[11px] text-slate-500 font-mono mt-0.5">
                                        {customerAdvanceWalletBalance > 0
                                          ? `₹${visitDueAfterWallet.toFixed(2)} visit (₹${customerAdvanceWalletBalance.toFixed(2)} from wallet) + ₹${customerCreditDue.toFixed(2)} previous credit`
                                          : `₹${selectedVisitBalanceDue.toFixed(2)} visit + ₹${customerCreditDue.toFixed(2)} previous credit`}
                                      </span>
                                    ) : (isSelectedVisitActive && isWalletCoveringVisit && selectedVisitBalanceDue > 0) ? (
                                      <span className="text-[11px] text-emerald-700 font-mono mt-0.5">
                                        Visit bill (₹{selectedVisitBalanceDue.toFixed(2)}) fully covered by pre-paid wallet
                                      </span>
                                    ) : (isSelectedVisitActive && customerAdvanceWalletBalance > 0 && selectedVisitBalanceDue > 0) ? (
                                      <span className="text-[11px] text-slate-500 font-mono mt-0.5">
                                        ₹{selectedVisitBalanceDue.toFixed(2)} total bill - ₹{customerAdvanceWalletBalance.toFixed(2)} wallet deposit
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className={`font-mono text-xl font-black ${
                                    (!isSelectedVisitActive && selectedVisitBalanceDue === 0)
                                      ? "text-emerald-700"
                                      : selectedVisitSurplusAdvance > 0
                                      ? "text-amber-700"
                                      : (isSelectedVisitActive && isWalletCoveringVisit && customerCreditDue > 0)
                                      ? "text-slate-900"
                                      : (isSelectedVisitActive && customerCreditDue > 0)
                                      ? "text-slate-900"
                                      : (isSelectedVisitActive && isWalletCoveringVisit)
                                      ? "text-emerald-700"
                                      : selectedVisitBalanceDue > 0
                                      ? "text-rose-700"
                                      : "text-emerald-700"
                                  }`}>
                                    ₹{((!isSelectedVisitActive && selectedVisitBalanceDue === 0)
                                      ? 0
                                      : selectedVisitSurplusAdvance > 0
                                      ? selectedVisitSurplusAdvance
                                      : (isSelectedVisitActive && isWalletCoveringVisit && customerCreditDue > 0)
                                      ? grandTotalCollectible
                                      : (isSelectedVisitActive && customerCreditDue > 0)
                                      ? grandTotalCollectible
                                      : (isSelectedVisitActive && isWalletCoveringVisit)
                                      ? 0
                                      : visitDueAfterWallet
                                    ).toFixed(2)}
                                  </span>
                                </div>
                              </div>
                            );
                          })()}

                          {/* WALLET DEPOSIT NOTICE: Customer's wallet balance auto-deducts on checkout */}
                          {customerAdvanceWalletBalance > 0 && isSelectedVisitActive && (
                            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between gap-2.5 animate-in fade-in">
                              <div className="flex items-center gap-2 text-xs text-emerald-900">
                                <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                                <div>
                                  <span className="font-bold">₹{customerAdvanceWalletBalance.toFixed(2)} Available in Pre-paid Wallet.</span>
                                  <span className="text-[11px] text-emerald-700 block">Automatically deducts from this bill on settlement and at 2:00 AM auto-close.</span>
                                </div>
                              </div>
                              <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg text-[10px] font-mono font-bold border border-emerald-300">
                                Auto-applied
                              </span>
                            </div>
                          )}

                          {/* FULL PAYMENT & PARTIAL PAYMENT ACTION BUTTONS */}
                          {(() => {
                            const customerCreditDue = selectedVisitPreviousCreditDue;
                            const isWalletCoveringVisit = isSelectedVisitActive && customerAdvanceWalletBalance >= selectedVisitBalanceDue;
                            const effectiveVisitDue = Math.max(0, Math.round((selectedVisitBalanceDue - (isSelectedVisitActive ? customerAdvanceWalletBalance : 0)) * 100) / 100);
                            const grandTotalCollectible = selectedVisitGrandTotal;

                            return isSelectedVisitActive ? (
                              <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                {isWalletCoveringVisit ? (
                                  /* Case 1: Pre-paid wallet covers the visit bill completely. Hide Pay Visit Only and Custom Amount. */
                                  <div className="flex items-center gap-2.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => handleCloseVisit(selectedVisit.id, 0, selectedVisitNumber)}
                                      disabled={closingVisit}
                                      className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-2"
                                    >
                                      <Check className="w-4 h-4 text-emerald-400" />
                                      <span>
                                        {closingVisit
                                          ? 'Closing...'
                                          : selectedVisitBalanceDue > 0
                                          ? `Close Visit (Deduct ₹${selectedVisitBalanceDue.toFixed(2)} from Wallet)`
                                          : 'Close Visit'}
                                      </span>
                                    </button>

                                    {customerCreditDue > 0 && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setPaymentCloseModal({
                                              open: true,
                                              mode: 'all',
                                              visitId: selectedVisit.id,
                                              visitTotal: 0,
                                              previousCreditDue: customerCreditDue
                                            });
                                          }}
                                          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer flex items-center gap-2"
                                        >
                                          <CheckCircle2 className="w-4 h-4 text-white" />
                                          <span>Pay Outstanding Credit (₹{customerCreditDue.toFixed(2)}) &amp; Close</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => setShowSettleModal(true)}
                                          className="px-4 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 active:scale-95 rounded-xl text-xs font-semibold shadow-2xs transition-all cursor-pointer flex items-center gap-1.5"
                                        >
                                          <span>Settle Credit Only (₹{customerCreditDue.toFixed(2)})</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                ) : effectiveVisitDue > 0 ? (
                                  <div className="w-full flex items-center justify-end">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPaymentCloseModal({
                                          open: true,
                                          mode: customerCreditDue > 0 ? 'all' : 'visit',
                                          visitId: selectedVisit.id,
                                          visitTotal: selectedVisitBalanceDue,
                                          previousCreditDue: customerCreditDue
                                        });
                                      }}
                                      title={`Settle & close visit (₹${(customerCreditDue > 0 ? grandTotalCollectible : effectiveVisitDue).toFixed(2)})`}
                                      className="px-7 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-xl text-sm font-bold shadow-sm shadow-emerald-600/25 hover:shadow-md hover:shadow-emerald-600/30 transition-all cursor-pointer inline-flex items-center justify-center gap-2"
                                    >
                                      <CreditCard className="w-4 h-4 text-emerald-100 shrink-0" />
                                      <span>Pay</span>
                                      <ArrowRight className="w-4 h-4 text-emerald-100 shrink-0" />
                                    </button>
                                  </div>
                                ) : selectedVisitSurplusAdvance > 0 ? (
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full">
                                    <button
                                      type="button"
                                      disabled={closingWithSurplus}
                                      onClick={() => handleCloseVisitWithSurplus(selectedVisit.id, 'refund', selectedVisitSurplusAdvance)}
                                      className="flex-1 py-2.5 px-4 bg-amber-600 hover:bg-amber-500 active:scale-95 text-white rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
                                    >
                                      <Banknote className="w-4 h-4" />
                                      <span>{closingWithSurplus ? 'Processing...' : `Refund ₹${selectedVisitSurplusAdvance.toFixed(2)} Cash Change & Close`}</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={closingWithSurplus}
                                      onClick={() => handleCloseVisitWithSurplus(selectedVisit.id, 'carry_forward', selectedVisitSurplusAdvance)}
                                      className="flex-1 py-2.5 px-4 bg-emerald-700 hover:bg-emerald-600 active:scale-95 text-white rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer flex items-center justify-center gap-2"
                                    >
                                      <Wallet className="w-4 h-4" />
                                      <span>{closingWithSurplus ? 'Processing...' : `Save ₹${selectedVisitSurplusAdvance.toFixed(2)} to Wallet (Next Visit) & Close`}</span>
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => handleCloseVisit(selectedVisit.id, 0, selectedVisitNumber)}
                                      disabled={closingVisit}
                                      className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-2"
                                    >
                                      <Check className="w-4 h-4 text-emerald-400" />
                                      <span>{closingVisit ? 'Closing...' : 'Close Visit'}</span>
                                    </button>
                                    {customerCreditDue > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setShowSettleModal(true)}
                                        className="px-4 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
                                      >
                                        <span>Settle Outstanding Credit (₹{customerCreditDue.toFixed(2)})</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            ) : null;
                          })()}

                          {!isSelectedVisitActive && selectedVisit.endTime && (
                            <div className="pt-2 text-xs text-slate-500 font-mono flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span>✓ Visit Closed at {new Date(selectedVisit.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                {selectedVisitBalanceDue > 0 ? (
                                  (customerData.customer.phone.startsWith('WALK-') || selectedVisit.paymentStatus === 'unsettled') ? (
                                    <span className="text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                      Unsettled Walk-in Bill (₹{selectedVisitBalanceDue.toFixed(2)})
                                    </span>
                                  ) : selectedVisit.paymentStatus === 'loss' ? (
                                    <span className="text-slate-500 font-semibold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                                      Written off as Walk-in Loss
                                    </span>
                                  ) : (
                                    <span className="text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                                      Unpaid ₹{selectedVisitBalanceDue.toFixed(2)} recorded to Outstanding Balance
                                    </span>
                                  )
                                ) : (
                                  <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                    Paid in Full
                                  </span>
                                )}
                              </div>

                              {selectedVisitBalanceDue > 0 && (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const hasCreditRecords = Boolean(selectedVisit.creditRecords && selectedVisit.creditRecords.some((c: any) => c.status === 'unpaid'));
                                      const isUnsettledWalkin = Boolean((customerData.customer.phone.startsWith('WALK-') || selectedVisit.paymentStatus === 'unsettled') && !hasCreditRecords);
                                      setPaymentCloseModal({
                                        open: true,
                                        mode: 'visit',
                                        visitId: selectedVisit.id,
                                        visitTotal: selectedVisitBalanceDue,
                                        previousCreditDue: 0,
                                        isClosedVisit: true,
                                        isUnsettledWalkin
                                      });
                                    }}
                                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer shadow-2xs"
                                  >
                                    Settle Payment
                                  </button>
                                  {(customerData.customer.phone.startsWith('WALK-') || selectedVisit.paymentStatus === 'unsettled') && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        if (confirm(`Write off this ₹${selectedVisitBalanceDue.toFixed(2)} unpaid walk-in bill as loss?`)) {
                                          try {
                                            await api.post(`/visits/${selectedVisit.id}/mark-loss`, {});
                                            if (selectedPhone) await loadCustomerHistory(selectedPhone);
                                          } catch (err: any) {
                                            alert(err.message || 'Failed to mark as loss');
                                          }
                                        }
                                      }}
                                      className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                                    >
                                      Mark as Loss
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                      </div>
                    </div>
                  ) : (
                    <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                        <Coffee className="w-6 h-6 text-slate-400" />
                      </div>
                      <h3 className="font-bold text-sm text-slate-900 font-display">
                        No visits recorded {isViewingToday ? 'today' : `on ${formatDisplayDate(selectedDate)}`}
                      </h3>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Use the <strong>[+ Assign Table]</strong> or <strong>[+ Add Item / Order]</strong> buttons above to start activity. A visit is automatically created.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 1B: DAY-WISE VISITS HISTORY (ALL VISITS + ARCHIVED SESSIONS GROUPED BY DATE) */}
              {activeTab === 'visits' && (() => {
                type ConsolidatedOrderRow = {
                  key: string;
                  name: string;
                  category?: string;
                  price: number;
                  quantity: number;
                  total: number;
                };

                type TablePlayRow = {
                  id: string | number;
                  tableName: string;
                  gameType: string;
                  playerCount: number;
                  startTime: string;
                  endTime?: string;
                  cost: number;
                };

                type PaymentBadge = {
                  method: string;
                  amount: number;
                };

                type UnifiedVisitRow = {
                  id: string;
                  isLegacy: boolean;
                  isQuickSale: boolean;
                  dateStr: string;
                  startTime: string;
                  endTime?: string | null;
                  status: string;
                  paymentStatus: string;
                  totalBill: number;
                  paidAmount: number;
                  balanceDue: number;
                  tablePlays: TablePlayRow[];
                  consolidatedOrders: ConsolidatedOrderRow[];
                  totalItemUnits: number;
                  customAmount: number;
                  customAmountNote?: string | null;
                  paymentBadges: PaymentBadge[];
                };

                const dayBuckets = new Map<
                  string,
                  {
                    dateStr: string;
                    formattedDate: string;
                    isToday: boolean;
                    hasPostCutover: boolean;
                    totalBill: number;
                    totalPaid: number;
                    totalDue: number;
                    items: UnifiedVisitRow[];
                  }
                >();

                const getIstDateKeyFromIso = (iso: string) => {
                  const d = new Date(iso);
                  const parts = new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'Asia/Kolkata',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit'
                  }).formatToParts(d);
                  const y = parts.find((p) => p.type === 'year')?.value || '2026';
                  const m = parts.find((p) => p.type === 'month')?.value || '01';
                  const day = parts.find((p) => p.type === 'day')?.value || '01';
                  return `${y}-${m}-${day}`;
                };

                const formatVisitDayHeading = (dateStr: string) => {
                  try {
                    return new Intl.DateTimeFormat('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      weekday: 'short',
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric'
                    }).format(new Date(`${dateStr}T00:00:00+05:30`));
                  } catch {
                    return formatDisplayDate(dateStr);
                  }
                };

                const formatDurationLabel = (startIso: string, endIso?: string | null) => {
                  if (!endIso) return null;
                  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
                  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
                  const mins = Math.max(1, Math.round(diffMs / 60000));
                  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
                };

                const consolidateOrders = (
                  orders: {
                    name: string;
                    category?: string;
                    price: number;
                    quantity: number;
                    total: number;
                  }[]
                ): { rows: ConsolidatedOrderRow[]; totalUnits: number } => {
                  const grouped = new Map<string, ConsolidatedOrderRow>();
                  let totalUnits = 0;
                  for (const o of orders || []) {
                    const qty = Number(o.quantity || 1);
                    const unitPrice = Number(o.price || 0);
                    const rowTotal = Number(o.total ?? unitPrice * qty);
                    totalUnits += qty;
                    const key = `${(o.name || 'Item').trim().toLowerCase()}__${unitPrice}`;
                    const existing = grouped.get(key);
                    if (existing) {
                      existing.quantity += qty;
                      existing.total += rowTotal;
                    } else {
                      grouped.set(key, {
                        key,
                        name: o.name || 'Item',
                        category: o.category,
                        price: unitPrice,
                        quantity: qty,
                        total: rowTotal
                      });
                    }
                  }
                  return {
                    rows: Array.from(grouped.values()).sort((a, b) => b.total - a.total || b.quantity - a.quantity),
                    totalUnits
                  };
                };

                const summarizePayments = (
                  payments: { amount: number; method?: string | null }[]
                ): PaymentBadge[] => {
                  const map = new Map<string, number>();
                  for (const p of payments || []) {
                    const amt = Number(p.amount || 0);
                    if (amt <= 0) continue;
                    const method = (p.method || 'Cash').toUpperCase();
                    map.set(method, (map.get(method) || 0) + amt);
                  }
                  return Array.from(map.entries()).map(([method, amount]) => ({ method, amount }));
                };

                for (const d of customerData.timeline || []) {
                  const bucket = dayBuckets.get(d.date) || {
                    dateStr: d.date,
                    formattedDate: formatVisitDayHeading(d.date),
                    isToday: Boolean(d.isToday || d.date === todayStr),
                    hasPostCutover: false,
                    totalBill: 0,
                    totalPaid: 0,
                    totalDue: 0,
                    items: []
                  };
                  bucket.hasPostCutover = true;
                  for (const v of d.visits || []) {
                    const paid = v.paidAmount || 0;
                    const bill = v.totalBill || 0;
                    const due = Math.max(0, v.balanceDue ?? bill - paid);
                    const { rows: consolidatedOrders, totalUnits } = consolidateOrders(v.orders || []);
                    bucket.totalBill += bill;
                    bucket.totalPaid += paid;
                    bucket.totalDue += due;
                    bucket.items.push({
                      id: v.id,
                      isLegacy: false,
                      isQuickSale: Boolean(v.id?.startsWith('QS_')),
                      dateStr: d.date,
                      startTime: v.startTime,
                      endTime: v.endTime,
                      status: v.status,
                      paymentStatus: v.paymentStatus,
                      totalBill: bill,
                      paidAmount: paid,
                      balanceDue: due,
                      tablePlays: (v.tablePlays || []).map((tp) => ({
                        id: tp.id,
                        tableName: tp.tableName || tp.gameType,
                        gameType: tp.gameType,
                        playerCount: tp.playerCount || 1,
                        startTime: tp.startTime,
                        endTime: tp.endTime,
                        cost: tp.endTime ? Number(tp.cost || 0) : getLivePlayCost(tp)
                      })),
                      consolidatedOrders,
                      totalItemUnits: totalUnits,
                      customAmount: v.customAmount || 0,
                      customAmountNote: v.customAmountNote,
                      paymentBadges: summarizePayments(v.payments || [])
                    });
                  }
                  dayBuckets.set(d.date, bucket);
                }

                for (const ls of customerData.legacySessions || []) {
                  const dateKey = getIstDateKeyFromIso(ls.startTime);
                  const bucket = dayBuckets.get(dateKey) || {
                    dateStr: dateKey,
                    formattedDate: formatVisitDayHeading(dateKey),
                    isToday: dateKey === todayStr,
                    hasPostCutover: false,
                    totalBill: 0,
                    totalPaid: 0,
                    totalDue: 0,
                    items: []
                  };
                  const bill = ls.totalBill || 0;
                  const paid = ls.paidAmount || 0;
                  const due = Math.max(0, ls.balanceDue || 0);
                  const { rows: consolidatedOrders, totalUnits } = consolidateOrders(ls.orders || []);
                  bucket.totalBill += bill;
                  bucket.totalPaid += paid;
                  bucket.totalDue += due;
                  bucket.items.push({
                    id: ls.id,
                    isLegacy: true,
                    isQuickSale: false,
                    dateStr: dateKey,
                    startTime: ls.startTime,
                    endTime: ls.endTime,
                    status: ls.status,
                    paymentStatus: ls.paymentStatus,
                    totalBill: bill,
                    paidAmount: paid,
                    balanceDue: due,
                    tablePlays: (ls.tablePlays || []).map((tp) => ({
                      id: tp.id,
                      tableName: tp.tableName || tp.gameType,
                      gameType: tp.gameType,
                      playerCount: tp.playerCount || 1,
                      startTime: tp.startTime,
                      endTime: tp.endTime,
                      cost: Number(tp.cost || 0)
                    })),
                    consolidatedOrders,
                    totalItemUnits: totalUnits,
                    customAmount: ls.customAmount || 0,
                    customAmountNote: null,
                    paymentBadges: summarizePayments(ls.payments || [])
                  });
                  dayBuckets.set(dateKey, bucket);
                }

                const sortedDays = Array.from(dayBuckets.values())
                  .map((b) => ({
                    ...b,
                    items: b.items.sort(
                      (a, c) => new Date(c.startTime).getTime() - new Date(a.startTime).getTime()
                    )
                  }))
                  .filter((b) => {
                    if (b.items.length === 0) return false;
                    if (visitsHistoryFilter === 'unpaid') return b.totalDue > 0.5;
                    return true;
                  })
                  .sort((a, b) => b.dateStr.localeCompare(a.dateStr));

                const totalFilteredVisits = sortedDays.reduce((acc, d) => acc + d.items.length, 0);

                return (
                  <div className="space-y-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-slate-500" />
                          <span>Visits History</span>
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {sortedDays.length} {sortedDays.length === 1 ? 'day' : 'days'} • {totalFilteredVisits}{' '}
                          {totalFilteredVisits === 1 ? 'visit' : 'visits'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVisitsHistoryFilter('all')}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            visitsHistoryFilter === 'all'
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          All Days
                        </button>
                        <button
                          type="button"
                          onClick={() => setVisitsHistoryFilter('unpaid')}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            visitsHistoryFilter === 'unpaid'
                              ? 'bg-rose-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          With Pending Due
                        </button>
                      </div>
                    </div>

                    {sortedDays.length === 0 ? (
                      <div className="bg-white rounded-2xl border border-slate-200 py-14 text-center space-y-1.5">
                        <Calendar className="w-7 h-7 text-slate-300 mx-auto" />
                        <p className="text-sm font-bold text-slate-700">
                          {visitsHistoryFilter === 'unpaid'
                            ? 'No days with unpaid visit balance'
                            : 'No visits recorded yet for this customer'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {sortedDays.map((day) => (
                          <div
                            key={day.dateStr}
                            className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs"
                          >
                            {/* Day Header Strip */}
                            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-extrabold text-slate-900 font-display">
                                  {day.formattedDate}
                                </span>
                                {day.isToday && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    Today
                                  </span>
                                )}
                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                  {day.items.length} {day.items.length === 1 ? 'Visit' : 'Visits'}
                                </span>
                              </div>

                              <div className="flex items-center gap-3 flex-wrap text-xs font-mono">
                                <span className="text-slate-600">
                                  Day Total: <strong className="text-slate-900">₹{Math.round(day.totalBill).toLocaleString('en-IN')}</strong>
                                </span>
                                {day.totalPaid > 0 && (
                                  <span className="text-emerald-700">
                                    Paid: <strong>₹{Math.round(day.totalPaid).toLocaleString('en-IN')}</strong>
                                  </span>
                                )}
                                {day.totalDue > 0.5 && (
                                  <span className="text-rose-700 font-bold">
                                    Due: ₹{Math.round(day.totalDue).toLocaleString('en-IN')}
                                  </span>
                                )}
                                {day.hasPostCutover && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedDate(day.dateStr);
                                      setActiveTab('today');
                                    }}
                                    className="text-[11px] font-sans font-bold text-blue-600 hover:underline flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <span>Open Day</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Individual Structured Visit Cards for this Day */}
                            <div className="p-3 sm:p-4 space-y-3">
                              {day.items.map((item, vIdx) => {
                                const visitNumber = day.items.length - vIdx;
                                const tStart = new Date(item.startTime).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: true
                                });
                                const tEnd = item.endTime
                                  ? new Date(item.endTime).toLocaleTimeString('en-IN', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      hour12: true
                                    })
                                  : null;
                                const durationLabel = formatDurationLabel(item.startTime, item.endTime);
                                const isActive = item.status === 'active';
                                const isPaid = item.balanceDue <= 0.5 && (item.paidAmount > 0 || item.totalBill === 0);

                                return (
                                  <div
                                    key={item.id}
                                    className="rounded-xl border border-slate-200 bg-slate-50/50 overflow-hidden"
                                  >
                                    {/* Visit Card Header */}
                                    <div className="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-800 font-mono">
                                          {item.isQuickSale
                                            ? 'Counter Sale'
                                            : day.items.length > 1
                                              ? `Visit #${visitNumber}`
                                              : 'Visit'}
                                        </span>

                                        <span className="text-xs font-mono font-bold text-slate-700 flex items-center gap-1">
                                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                                          <span>
                                            {tStart}
                                            {tEnd ? ` – ${tEnd}` : ''}
                                          </span>
                                        </span>

                                        {durationLabel && (
                                          <span className="text-[10px] font-mono font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                            {durationLabel}
                                          </span>
                                        )}

                                        <span
                                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                            isActive
                                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                                              : isPaid
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : item.paidAmount > 0
                                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                                          }`}
                                        >
                                          {isActive
                                            ? 'Live'
                                            : isPaid
                                              ? 'Paid'
                                              : item.paidAmount > 0
                                                ? 'Partial'
                                                : 'Credit'}
                                        </span>

                                        {item.paymentBadges.map((pb) => (
                                          <span
                                            key={pb.method}
                                            className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200"
                                          >
                                            {pb.method} ₹{Math.round(pb.amount).toLocaleString('en-IN')}
                                          </span>
                                        ))}
                                      </div>

                                      <div className="flex items-center gap-3 font-mono text-xs shrink-0">
                                        <span className="text-slate-500">
                                          Visit Total:{' '}
                                          <strong className="font-black text-slate-900 text-sm">
                                            ₹{Math.round(item.totalBill).toLocaleString('en-IN')}
                                          </strong>
                                        </span>
                                        {item.paidAmount > 0 && item.balanceDue > 0.5 && (
                                          <span className="text-emerald-700 font-bold text-[11px]">
                                            Paid ₹{Math.round(item.paidAmount).toLocaleString('en-IN')}
                                          </span>
                                        )}
                                        {item.balanceDue > 0.5 && (
                                          <span className="text-rose-700 font-bold text-[11px] px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200">
                                            Due ₹{Math.round(item.balanceDue).toLocaleString('en-IN')}
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {/* Visit Breakdown Body: Tables, Consolidated Items, Custom Amount */}
                                    <div className="p-3 sm:p-3.5 space-y-3">
                                      {item.tablePlays.length > 0 && (
                                        <div className="space-y-1.5">
                                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-1.5">
                                            <Gamepad2 className="w-3 h-3 text-blue-500" />
                                            <span>Tables Played ({item.tablePlays.length})</span>
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {item.tablePlays.map((tp, tpIdx) => {
                                              const tpStart = new Date(tp.startTime).toLocaleTimeString('en-IN', {
                                                hour: '2-digit',
                                                minute: '2-digit',
                                                hour12: true
                                              });
                                              const tpEnd = tp.endTime
                                                ? new Date(tp.endTime).toLocaleTimeString('en-IN', {
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                    hour12: true
                                                  })
                                                : null;
                                              const tpDur = formatDurationLabel(tp.startTime, tp.endTime);

                                              return (
                                                <div
                                                  key={tp.id || tpIdx}
                                                  className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                                                >
                                                  <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 truncate">
                                                      {tp.tableName}
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 font-mono">
                                                      {tpStart}
                                                      {tpEnd ? ` – ${tpEnd}` : ' (Running)'}
                                                      {tpDur ? ` · ${tpDur}` : ''}
                                                      {tp.playerCount > 1 ? ` · ${tp.playerCount}P` : ''}
                                                    </div>
                                                  </div>
                                                  <span className="font-mono font-bold text-slate-900 shrink-0">
                                                    ₹{Math.round(tp.cost).toLocaleString('en-IN')}
                                                  </span>
                                                </div>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}

                                      {item.consolidatedOrders.length > 0 && (
                                        <div className="space-y-1.5">
                                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-1.5">
                                            <Coffee className="w-3 h-3 text-amber-500" />
                                            <span>Items Ordered ({item.totalItemUnits})</span>
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                            {item.consolidatedOrders.map((ord) => (
                                              <div
                                                key={ord.key}
                                                className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs"
                                              >
                                                <div className="min-w-0 flex items-center gap-2">
                                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-[10px] text-slate-800 shrink-0">
                                                    {ord.quantity}×
                                                  </span>
                                                  <div className="min-w-0">
                                                    <div className="font-semibold text-slate-900 truncate">
                                                      {ord.name}
                                                    </div>
                                                    {ord.price > 0 && (
                                                      <div className="text-[10px] text-slate-400 font-mono">
                                                        ₹{Math.round(ord.price)} each
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                                <span className="font-mono font-bold text-slate-900 shrink-0">
                                                  ₹{Math.round(ord.total).toLocaleString('en-IN')}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        </div>
                                      )}

                                      {item.customAmount !== 0 && (
                                        <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <Coins className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                            <span className="font-semibold text-slate-900">Custom Amount</span>
                                            {item.customAmountNote && (
                                              <span className="text-[11px] text-slate-500 truncate">
                                                ({item.customAmountNote})
                                              </span>
                                            )}
                                          </div>
                                          <span className="font-mono font-bold text-slate-900 shrink-0">
                                            ₹{Math.round(item.customAmount).toLocaleString('en-IN')}
                                          </span>
                                        </div>
                                      )}

                                      {item.tablePlays.length === 0 &&
                                        item.consolidatedOrders.length === 0 &&
                                        item.customAmount === 0 && (
                                          <p className="text-[11px] text-slate-400 italic">
                                            Direct account / balance adjustment entry
                                          </p>
                                        )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB 2: UNIFIED PASSBOOK (EVERY BILL, EVERY PAYMENT + OLD OUTSTANDINGS) */}
              {activeTab === 'history' && (() => {
                const entries = customerData.passbook || [];
                const filteredEntries = entries.filter((entry) => {
                  if (passbookFilter === 'payments') {
                    return (
                      entry.entryType === 'payment' ||
                      entry.entryType === 'wallet_deposit' ||
                      entry.entryType === 'wallet_deduction' ||
                      entry.entryType === 'refund'
                    );
                  }
                  if (passbookFilter === 'unpaid') {
                    return entry.isUnpaid;
                  }
                  return true;
                });

                const togglePassbookExpand = (id: string) => {
                  setExpandedPassbookIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                };

                const paymentEntriesCount = entries.filter(
                  (e) =>
                    e.entryType === 'payment' ||
                    e.entryType === 'wallet_deposit' ||
                    e.entryType === 'wallet_deduction' ||
                    e.entryType === 'refund'
                ).length;
                const unpaidEntriesCount = entries.filter((e) => e.isUnpaid).length;

                return (
                  <div className="space-y-4">
                    {/* Passbook Header & Simple Filters */}
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setPassbookFilter('all')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            passbookFilter === 'all'
                              ? 'bg-slate-900 text-white shadow-xs'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          <span>All Activity</span>
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                            passbookFilter === 'all' ? 'bg-slate-700 text-slate-200' : 'bg-white text-slate-700'
                          }`}>
                            {entries.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPassbookFilter('payments')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            passbookFilter === 'payments'
                              ? 'bg-emerald-700 text-white shadow-xs'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          <span>Payments Only</span>
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                            passbookFilter === 'payments' ? 'bg-emerald-800 text-emerald-100' : 'bg-white text-emerald-800'
                          }`}>
                            {paymentEntriesCount}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPassbookFilter('unpaid')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                            passbookFilter === 'unpaid'
                              ? 'bg-rose-700 text-white shadow-xs'
                              : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          <span>Unpaid Only</span>
                          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                            passbookFilter === 'unpaid' ? 'bg-rose-800 text-rose-100' : 'bg-white text-rose-800'
                          }`}>
                            {unpaidEntriesCount}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-mono">
                        <span className="text-slate-500">
                          Current Due:{' '}
                          <strong className={customerData.customer.currentUdharDue > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                            ₹{customerData.customer.currentUdharDue.toFixed(2)}
                          </strong>
                        </span>
                        {(customerData.customer.activeVisitsDue ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[11px]">
                            +₹{(customerData.customer.activeVisitsDue || 0).toFixed(0)} Live Open
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Passbook Entries Statement */}
                    {filteredEntries.length === 0 ? (
                      <div className="p-12 text-center text-slate-500 text-xs bg-white rounded-2xl border border-slate-200 space-y-2">
                        <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                        <p className="font-bold text-slate-800 text-sm">
                          {passbookFilter === 'unpaid'
                            ? 'No unpaid bills or pending balances'
                            : passbookFilter === 'payments'
                            ? 'No payments recorded yet'
                            : 'No activity recorded for this customer yet'}
                        </p>
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                        {/* Desktop Table Column Headers */}
                        <div className="hidden md:grid md:grid-cols-12 gap-3 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono">
                          <div className="col-span-2">Date &amp; Time</div>
                          <div className="col-span-4">What Happened</div>
                          <div className="col-span-2 text-right">Bill (+)</div>
                          <div className="col-span-2 text-right">Paid (-)</div>
                          <div className="col-span-2 text-right">Balance Left</div>
                        </div>

                        <div className="divide-y divide-slate-100">
                          {filteredEntries.map((entry) => {
                            const isExpanded = expandedPassbookIds.has(entry.id);
                            const isLegacy = entry.entryType === 'old_outstandings';
                            const isPayment = entry.entryType === 'payment' || entry.entryType === 'wallet_deduction';
                            const isWalletTopup = entry.entryType === 'wallet_deposit';
                            const isRefund = entry.entryType === 'refund';
                            const isBill = entry.entryType === 'visit_bill';
                            const hasExpandable =
                              (isBill && entry.details && ((entry.details.tablePlays?.length || 0) > 0 || (entry.details.orders?.length || 0) > 0 || (entry.details.customAmount || 0) !== 0)) ||
                              isLegacy;

                            return (
                              <div
                                key={entry.id}
                                className={`transition-colors ${
                                  isLegacy
                                    ? 'bg-purple-50/35 hover:bg-purple-50/60'
                                    : isPayment
                                    ? 'bg-emerald-50/20 hover:bg-emerald-50/40'
                                    : isWalletTopup
                                    ? 'bg-teal-50/20 hover:bg-teal-50/40'
                                    : entry.isUnpaid && isBill
                                    ? 'bg-rose-50/25 hover:bg-rose-50/45'
                                    : 'hover:bg-slate-50/80'
                                }`}
                              >
                                <div className="grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-3 px-4 py-3 items-center text-xs">
                                  {/* Date & Time */}
                                  <div className="md:col-span-2 flex md:flex-col items-center md:items-start justify-between gap-1">
                                    <span className="font-bold text-slate-900 font-display text-xs">
                                      {entry.formattedDate}
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-mono">
                                      {isLegacy ? 'Till Cutover' : entry.timeStr}
                                    </span>
                                  </div>

                                  {/* What Happened */}
                                  <div className="md:col-span-4 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className={`font-bold text-xs ${
                                        isLegacy
                                          ? 'text-purple-950'
                                          : isPayment
                                          ? 'text-emerald-900'
                                          : isWalletTopup
                                          ? 'text-teal-900'
                                          : 'text-slate-900'
                                      }`}>
                                        {entry.title}
                                      </span>

                                      {entry.method && (
                                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold border ${
                                          entry.method === 'UPI'
                                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                            : entry.method === 'Wallet'
                                            ? 'bg-teal-50 text-teal-700 border-teal-200'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        }`}>
                                          {entry.method}
                                        </span>
                                      )}

                                      {entry.statusLabel && (isBill || isLegacy || entry.entryType === 'manual_credit') && (
                                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold border ${
                                          entry.statusLabel === 'Live Active'
                                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                                            : entry.statusLabel === 'Paid' || entry.statusLabel === 'Cleared'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : entry.statusLabel === 'Partially Paid'
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : entry.statusLabel === 'Written Off'
                                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                                            : 'bg-rose-50 text-rose-700 border-rose-200'
                                        }`}>
                                          {entry.statusLabel}
                                        </span>
                                      )}
                                    </div>

                                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                      {entry.subtitle}
                                    </p>

                                    <div className="flex items-center gap-3 mt-1 flex-wrap">
                                      {hasExpandable && (
                                        <button
                                          type="button"
                                          onClick={() => togglePassbookExpand(entry.id)}
                                          className="text-[10px] font-bold text-slate-600 hover:text-slate-900 inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                          <span>{isExpanded ? 'Hide Details' : 'See Details'}</span>
                                          <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                                        </button>
                                      )}

                                      {entry.visitId && (
                                        <button
                                          type="button"
                                          onClick={() => handleJumpToUdharVisit({ date: entry.dateStr, visitId: entry.visitId })}
                                          className="text-[10px] font-bold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                          <span>Open Visit</span>
                                          <ArrowRight className="w-3 h-3" />
                                        </button>
                                      )}

                                      {isLegacy && (customerData.legacySessions?.length || 0) > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => setActiveTab('legacy')}
                                          className="text-[10px] font-bold text-purple-700 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                        >
                                          <span>Open {customerData.legacySessions?.length} Raw Sessions</span>
                                          <ArrowRight className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {/* Mobile Financial Summary Grid */}
                                  <div className="md:hidden grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 font-mono text-[11px]">
                                    <div>
                                      <span className="text-[9px] text-slate-400 uppercase block">Bill (+)</span>
                                      <span className="font-bold text-slate-800">
                                        {entry.billAmount > 0 ? `+₹${entry.billAmount.toFixed(0)}` : '—'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-[9px] text-slate-400 uppercase block">Paid (-)</span>
                                      <span className="font-bold text-emerald-700">
                                        {entry.paidAmount > 0 ? `-₹${entry.paidAmount.toFixed(0)}` : '—'}
                                      </span>
                                    </div>
                                    <div className="text-right">
                                      <span className="text-[9px] text-slate-400 uppercase block">Balance</span>
                                      <span className={`font-black ${entry.runningDue > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                        ₹{entry.runningDue.toFixed(0)}
                                      </span>
                                    </div>
                                  </div>

                                  {/* Desktop Columns */}
                                  <div className="hidden md:block md:col-span-2 text-right font-mono font-bold">
                                    {entry.billAmount > 0 ? (
                                      <span className={isRefund ? 'text-amber-700' : 'text-slate-800'}>
                                        +₹{entry.billAmount.toFixed(2)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </div>

                                  <div className="hidden md:block md:col-span-2 text-right font-mono font-bold">
                                    {entry.paidAmount > 0 ? (
                                      <span className={isWalletTopup ? 'text-teal-700' : 'text-emerald-700'}>
                                        {isWalletTopup ? `+₹${entry.paidAmount.toFixed(2)} (W)` : `-₹${entry.paidAmount.toFixed(2)}`}
                                      </span>
                                    ) : (
                                      <span className="text-slate-300">—</span>
                                    )}
                                  </div>

                                  <div className="hidden md:block md:col-span-2 text-right font-mono">
                                    <span className={`font-black text-xs ${
                                      entry.runningDue > 0 ? 'text-rose-700' : 'text-emerald-700'
                                    }`}>
                                      ₹{entry.runningDue.toFixed(2)}
                                    </span>
                                    {entry.unpaidAmount > 0 && isBill && (
                                      <span className="block text-[9px] text-rose-600 font-bold">
                                        (Unpaid: ₹{entry.unpaidAmount.toFixed(0)})
                                      </span>
                                    )}
                                    {isLegacy && entry.unpaidAmount > 0 && (
                                      <span className="block text-[9px] text-rose-600 font-bold">
                                        (Still Due: ₹{entry.unpaidAmount.toFixed(0)})
                                      </span>
                                    )}
                                    {entry.runningWallet > 0 && (
                                      <span className="block text-[9px] text-teal-700 font-bold">
                                        Wallet: ₹{entry.runningWallet.toFixed(0)}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* Inline Expandable Receipt / Legacy Details */}
                                {isExpanded && entry.details && (
                                  <div className="px-4 pb-3 pt-1 md:pl-[16.666%] border-t border-slate-100/80 bg-slate-50/70">
                                    {isLegacy ? (
                                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono py-2">
                                        <div>
                                          <span className="text-slate-400 block text-[10px]">Legacy Sessions</span>
                                          <strong className="text-slate-900">{entry.details.legacyCount} sessions</strong>
                                        </div>
                                        <div>
                                          <span className="text-slate-400 block text-[10px]">Total Billed (Old)</span>
                                          <strong className="text-slate-900">₹{(entry.details.legacyTotalBilled || 0).toFixed(2)}</strong>
                                        </div>
                                        <div>
                                          <span className="text-slate-400 block text-[10px]">Balance Carried Oct 28</span>
                                          <strong className="text-slate-900">₹{(entry.details.openingBalance || 0).toFixed(2)}</strong>
                                        </div>
                                        <div>
                                          <span className="text-slate-400 block text-[10px]">Currently Pending</span>
                                          <strong className={(entry.details.currentRemainingDue || 0) > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                                            ₹{(entry.details.currentRemainingDue || 0).toFixed(2)}
                                          </strong>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="space-y-2 py-1.5 text-xs">
                                        {(entry.details.tablePlays?.length || 0) > 0 && (
                                          <div className="space-y-1">
                                            <span className="text-[10px] font-bold uppercase text-slate-400 font-mono">Tables Played</span>
                                            {entry.details.tablePlays.map((tp: any) => (
                                              <div key={tp.id} className="flex justify-between text-slate-700">
                                                <span className="flex items-center gap-1.5">
                                                  <Gamepad2 className="w-3 h-3 text-slate-400" />
                                                  <span>{tp.tableName}</span>
                                                </span>
                                                <span className="font-mono">₹{getLivePlayCost(tp).toFixed(2)}</span>
                                              </div>
                                            ))}
                                          </div>
                                        )}

                                        {(entry.details.orders?.length || 0) > 0 && (
                                          <div className="space-y-1">
                                            <span className="text-[10px] font-bold uppercase text-slate-400 font-mono">Cafe Items</span>
                                            {entry.details.orders.map((o: any) => (
                                              <div key={o.id} className="flex justify-between text-slate-700">
                                                <span className="flex items-center gap-1.5">
                                                  <Coffee className="w-3 h-3 text-slate-400" />
                                                  <span>{o.quantity}x {o.name}</span>
                                                </span>
                                                <span className="font-mono">₹{Number(o.total).toFixed(2)}</span>
                                              </div>
                                            ))}
                                          </div>
                                        )}

                                        {(entry.details.customAmount || 0) !== 0 && (
                                          <div className="flex justify-between text-slate-700">
                                            <div>
                                              <span className="flex items-center gap-1.5">
                                                <Coins className="w-3 h-3 text-amber-500" />
                                                <span>Custom Amount</span>
                                              </span>
                                              {entry.details.customAmountNote && (
                                                <p className="text-[10px] text-slate-500 pl-4.5">
                                                  {entry.details.customAmountNote}
                                                </p>
                                              )}
                                            </div>
                                            <span className="font-mono">₹{Number(entry.details.customAmount).toFixed(2)}</span>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB 3: PAST SESSION ARCHIVE */}
              {activeTab === 'legacy' && (
                <div className="space-y-4">
                  {/* Archive Banner */}
                  <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-purple-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-bold text-sm text-purple-950 font-display">
                          Past Session Archive (Pre-Cutover History)
                        </h3>
                        <p className="text-xs text-purple-800/80 mt-0.5 max-w-xl">
                          All historical sessions imported from the original Rebound system with itemized orders, tables played, and payments. Any unpaid balances were carried forward into <strong>Outstanding Balance</strong>.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-start sm:self-center font-mono text-xs">
                      <span className="px-3 py-1.5 rounded-xl bg-white border border-purple-200 text-purple-900 font-bold shadow-2xs">
                        {customerData.legacySessions?.length || 0} Archived Sessions
                      </span>
                    </div>
                  </div>

                  {/* Search inside archive if many sessions */}
                  {(customerData.legacySessions?.length || 0) > 3 && (
                    <div className="relative">
                      <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        id="legacy-sessions-search"
                        name="legacySearch"
                        type="text"
                        placeholder="Filter archived sessions by item name, table, staff, or date..."
                        value={legacySearchTerm}
                        onChange={(e) => setLegacySearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 font-medium"
                      />
                    </div>
                  )}

                  {/* Sessions List */}
                  {(!customerData.legacySessions || customerData.legacySessions.length === 0) ? (
                    <div className="p-12 text-center text-slate-400 text-xs bg-white rounded-2xl border border-slate-200">
                      No historical sessions found for this customer.
                    </div>
                  ) : (
                    customerData.legacySessions
                      .filter(ls => {
                        if (!legacySearchTerm.trim()) return true;
                        const term = legacySearchTerm.toLowerCase();
                        const matchId = ls.id.toLowerCase().includes(term);
                        const matchStaff = (ls.staffUsername || '').toLowerCase().includes(term);
                        const matchOrders = ls.orders.some(o => o.name.toLowerCase().includes(term));
                        const matchTables = ls.tablePlays.some(tp => tp.tableName.toLowerCase().includes(term));
                        return matchId || matchStaff || matchOrders || matchTables;
                      })
                      .map((ls, idx) => {
                        const isExpanded = expandedLegacyIds.has(ls.id);
                        const toggleExpand = () => {
                          setExpandedLegacyIds(prev => {
                            const next = new Set(prev);
                            if (next.has(ls.id)) next.delete(ls.id);
                            else next.add(ls.id);
                            return next;
                          });
                        };

                        const sDate = new Date(ls.startTime);
                        const formattedDate = sDate.toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric'
                        });
                        const timeStr = sDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const endTimeStr = ls.endTime ? new Date(ls.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;

                        return (
                          <div
                            key={ls.id}
                            className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden transition-all hover:border-purple-200"
                          >
                            {/* Session Card Header */}
                            <div 
                              onClick={toggleExpand}
                              className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 select-none"
                            >
                              <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 font-mono font-bold text-xs">
                                  #{idx + 1}
                                </div>
                                <div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-slate-900 text-sm font-display">
                                      {formattedDate} • {timeStr}
                                      {endTimeStr && ` - ${endTimeStr}`}
                                    </span>
                                    {ls.paymentStatus === 'paid' ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono">
                                        ✓ Settled
                                      </span>
                                    ) : ls.balanceDue > 0 ? (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 font-mono">
                                        Unpaid (On Account)
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 font-mono">
                                        {ls.paymentStatus}
                                      </span>
                                    )}
                                    {ls.staffUsername && (
                                      <span className="text-[10px] text-slate-500 font-mono bg-slate-100 px-2 py-0.5 rounded-full">
                                        Staff: {ls.staffUsername}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono mt-1">
                                    <span>ID: <code className="text-slate-700">{ls.id}</code></span>
                                    <span>•</span>
                                    <span>{ls.tablePlays.length} Tables</span>
                                    <span>•</span>
                                    <span>{ls.orders.length} Items</span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-4 sm:gap-6 self-end sm:self-center font-mono">
                                <div className="text-right">
                                  <div className="text-xs text-slate-500">
                                    Total: <strong className="text-slate-900 text-sm">₹{ls.totalBill.toFixed(2)}</strong>
                                  </div>
                                  <div className="text-[11px]">
                                    {ls.paidAmount > 0 && (
                                      <span className="text-emerald-700 font-bold mr-2">Paid: ₹{ls.paidAmount.toFixed(2)}</span>
                                    )}
                                    {ls.balanceDue > 0 && (
                                      <span className="text-rose-700 font-black">Due: ₹{ls.balanceDue.toFixed(2)}</span>
                                    )}
                                  </div>
                                </div>
                                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                              </div>
                            </div>

                            {/* Collapsible Details */}
                            {isExpanded && (
                              <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/50 space-y-4">
                                {/* Tables Played */}
                                {ls.tablePlays.length > 0 && (
                                  <div className="space-y-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-1.5">
                                      <Gamepad2 className="w-3 h-3 text-purple-600" /> Tables & Stations Played:
                                    </span>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      {ls.tablePlays.map((tp, tpIdx) => (
                                        <div key={tp.id || tpIdx} className="p-2.5 rounded-xl bg-white border border-slate-200/80 flex items-center justify-between text-xs">
                                          <div>
                                            <div className="font-bold text-slate-900">{tp.tableName}</div>
                                            <div className="text-[10px] text-slate-400 font-mono">
                                              {tp.gameType} • {tp.playerCount || 1} Players
                                              {tp.startTime && ` • ${new Date(tp.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                                            </div>
                                          </div>
                                          <span className="font-mono font-bold text-slate-900">₹{tp.cost.toFixed(2)}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Items Ordered */}
                                {ls.orders.length > 0 && (
                                  <div className="space-y-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-1.5">
                                      <Coffee className="w-3 h-3 text-amber-600" /> Items & Food Ordered:
                                    </span>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                                      {ls.orders.map((o, oIdx) => (
                                        <div key={o.id || oIdx} className="p-2.5 rounded-xl bg-white border border-slate-200/80 flex items-center justify-between text-xs">
                                          <div>
                                            <div className="font-bold text-slate-900">{o.quantity}x {o.name}</div>
                                            <div className="text-[10px] text-slate-400 font-mono">
                                              {o.category || 'Item'} @ ₹{o.price}
                                            </div>
                                          </div>
                                          <span className="font-mono font-bold text-slate-900">₹{o.total.toFixed(2)}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {/* Historical Payments Recorded */}
                                {ls.payments.length > 0 && (
                                  <div className="space-y-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono flex items-center gap-1.5">
                                      <CreditCard className="w-3 h-3 text-emerald-600" /> Past Session Payments:
                                    </span>
                                    <div className="flex flex-wrap gap-2">
                                      {ls.payments.map((p, pIdx) => (
                                        <div key={p.id || pIdx} className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-mono text-emerald-900 flex items-center gap-2">
                                          <span>Method: <strong>{p.method}</strong></span>
                                          <span>•</span>
                                          <span>Amount: <strong>₹{p.amount.toFixed(2)}</strong></span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                  )}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* VIEW 2: FULL-WIDTH CUSTOMER DIRECTORY (When no customer is currently selected) */
        <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 font-display flex items-center gap-2">
                  <span>Customer Directory</span>
                  {!loadingList && (
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                      {totalCustomers}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  Customer profiles, active visits, and billing history
                </p>
              </div>

              {/* Search Bar */}
              <div className="relative w-full sm:w-80">
                <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="customers-directory-search"
                  name="customerDirectorySearch"
                  type="text"
                  placeholder="Search customer by name or phone number..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 font-semibold"
                />
              </div>
            </div>

            {/* Directory Error Banner */}
            {listError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-rose-900">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">Failed to load customer directory</p>
                    <p className="text-xs text-rose-700 mt-0.5">{listError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => loadCustomers(searchQuery.trim())}
                  className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 self-start sm:self-center cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {/* Customers Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider font-mono">
                    <th className="py-3 px-4">Customer Name</th>
                    <th className="py-3 px-4">Customer ID</th>
                    <th className="py-3 px-4">Phone Number</th>
                    <th className="py-3 px-4">Member Since</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadingList ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-slate-600" />
                        Loading registered customers...
                      </td>
                    </tr>
                  ) : listError ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-rose-600 font-semibold">
                        Unable to fetch customers while server connection is down.
                      </td>
                    </tr>
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        No customers found matching &quot;{searchQuery}&quot;. Click &quot;+ Register New Customer&quot; above to create one.
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => {
                      const isWalkIn = Boolean(c.phone && (c.phone.startsWith('WALK-') || c.phone.replace(/\D/g, '').length < 10));
                      return (
                        <tr 
                          key={c.id || c.phone} 
                          className="hover:bg-slate-50 font-medium group transition-colors"
                        >
                          <td 
                            onClick={() => {
                              setSelectedPhone(c.phone);
                              router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                            }}
                            className="py-3 px-4 cursor-pointer"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs bg-slate-900 text-white">
                                {c.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 group-hover:text-blue-600 transition-colors">
                                  {c.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditCustomerTarget({
                                      id: c.id,
                                      name: c.name,
                                      firstName: c.firstName,
                                      lastName: c.lastName,
                                      phone: c.phone,
                                    });
                                  }}
                                  className="p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
                                  title={`Edit ${c.name}`}
                                  aria-label={`Edit ${c.name}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {isWalkIn && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                                    Walk-in
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td 
                            onClick={() => {
                              setSelectedPhone(c.phone);
                              router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                            }}
                            className="py-3 px-4 font-mono text-slate-500 cursor-pointer"
                          >
                            {isWalkIn ? (
                              <span className="text-slate-600 text-xs font-mono">
                                #{c.id}
                              </span>
                            ) : (
                              <span className="text-xs font-mono">#CUST-{String(c.id).padStart(3, '0')}</span>
                            )}
                          </td>
                          <td 
                            onClick={() => {
                              setSelectedPhone(c.phone);
                              router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                            }}
                            className="py-3 px-4 font-mono font-bold text-slate-700 cursor-pointer"
                          >
                            {isWalkIn ? (
                              <span className="text-slate-400 text-xs font-normal italic">
                                No phone
                              </span>
                            ) : (
                              <span>{c.phone}</span>
                            )}
                          </td>
                          <td 
                            onClick={() => {
                              setSelectedPhone(c.phone);
                              router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                            }}
                            className="py-3 px-4 text-slate-500 cursor-pointer"
                          >
                            {c.createdAt ? new Date(c.createdAt).toLocaleDateString() : 'Active Member'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {isWalkIn && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setRegisterWalkinTarget(c);
                                  }}
                                  className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-[11px] font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1"
                                >
                                  <UserPlus className="w-3 h-3 text-slate-500" />
                                  <span>+ Add Phone</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedPhone(c.phone);
                                  router.push(`/customers?phone=${encodeURIComponent(c.phone)}`);
                                }}
                                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1"
                              >
                                <span>View Profile →</span>
                              </button>
                              {isWalkIn && (
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (confirm(`Delete unregistered walk-in customer "${c.name}"?`)) {
                                      try {
                                        await api.delete(`/customers/${encodeURIComponent(c.phone)}`);
                                        await loadCustomers(searchQuery.trim());
                                      } catch (err: any) {
                                        alert(err.message || 'Failed to delete walk-in customer');
                                      }
                                    }
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Delete accidental duplicate walk-in"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer (50 per page) */}
            {!loadingList && !listError && totalCustomers > 0 && (
              <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <p className="text-slate-500 font-medium">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(currentPage * PAGE_SIZE, totalCustomers)} of{' '}
                  <span className="font-bold text-slate-900">{totalCustomers}</span> customers
                </p>

                {totalPages > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Previous
                    </button>

                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setCurrentPage(pageNum)}
                        className={`min-w-[32px] h-8 px-2 rounded-lg font-bold transition-colors cursor-pointer ${
                          pageNum === currentPage
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        {pageNum}
                      </button>
                    ))}

                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: REGISTER NEW CUSTOMER */}
      {showRegisterModal && (
        <RegisterCustomerModal
          onClose={() => setShowRegisterModal(false)}
          onSuccess={(newCust) => {
            setShowRegisterModal(false);
            loadCustomers();
            setSelectedPhone(newCust.phone);
            router.push(`/customers?phone=${encodeURIComponent(newCust.phone)}`);
          }}
        />
      )}

      {/* MODAL 2: ASSIGN TABLE DIRECTLY FROM CUSTOMER PAGE */}
      {showAssignTableModal && customerData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in zoom-in-95 p-6 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div>
                <h3 className="font-bold text-base text-slate-900 font-display">
                  Assign Table &amp; Start Play
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Customer: <strong className="text-slate-700">{customerData.customer.name}</strong>
                </p>
              </div>
              <button 
                onClick={() => {
                  setShowAssignTableModal(false);
                  setAssignTableSelected(null);
                }} 
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-4 pr-1 flex-1">
              {/* Step 1: Select Table */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2 font-mono">
                  1. Choose Table {assignTableSelected ? `(Selected: ${assignTableSelected.name || (assignTableSelected.gameType === 'PS4' ? `Station ${assignTableSelected.number}` : `${assignTableSelected.gameType} Table ${assignTableSelected.number}`)})` : ''}
                </label>
                <div className="space-y-2">
                  {loadingTables ? (
                    <div className="py-8 text-center text-xs text-slate-400">Loading tables...</div>
                  ) : floorTables.filter(t => t.status !== 'occupied').length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      All tables are currently occupied.
                    </div>
                  ) : (
                    floorTables.filter(t => t.status !== 'occupied').map((t) => {
                      const isPS4 = t.gameType === 'PS4';
                      const isSelected = assignTableSelected?.id === t.id;
                      const tableRate = t.ratePerHour || (isPS4 ? 80 : t.gameType === 'MidSnooker' ? 220 : 160);

                      return (
                        <div
                          key={t.id}
                          onClick={() => setAssignTableSelected(t)}
                          className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                            isSelected
                              ? 'border-blue-600 bg-blue-50/60 ring-2 ring-blue-500/20 shadow-xs'
                              : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs ${
                              isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'
                            }`}>
                              {isPS4 ? <Gamepad2 className="w-4 h-4" /> : `#${t.number}`}
                            </div>
                            <div>
                              <h4 className="font-bold text-xs text-slate-900">
                                {t.name || (isPS4 ? `Station ${t.number}` : `${t.gameType} Table ${t.number}`)}
                              </h4>
                              <p className="text-[10px] text-slate-500 font-mono">
                                {isPS4 ? 'PlayStation 4' : `${t.gameType} Billiards`} • Rate: ₹{tableRate}/hr
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAssignTableToCustomer(t.id, isPS4 ? ps4PlayerCount : 1);
                              }}
                              disabled={assigningTableId !== null}
                              className="px-2.5 py-1 bg-slate-900 hover:bg-blue-600 active:scale-95 disabled:opacity-50 text-white text-[11px] font-bold rounded-lg cursor-pointer flex items-center gap-1 shadow-2xs"
                              title="Start now with live timer"
                            >
                              <span>Start Now</span>
                            </button>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                              isSelected ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                            }`}>
                              {isSelected ? '✓ Selected' : 'Select'}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Step 2: Configure Timing & Settings (Shown when table is selected) */}
              {assignTableSelected && (
                <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-4 animate-in fade-in">
                  {/* PS4 Player Count selector if PS4 */}
                  {assignTableSelected.gameType === 'PS4' && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-indigo-900 font-mono">
                        PS4 Players Count &amp; Rate
                      </label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[
                          { count: 1, label: '1 Player', rate: '₹80/hr' },
                          { count: 2, label: '2 Players', rate: '₹150/hr' },
                          { count: 3, label: '3 Players', rate: '₹200/hr' },
                          { count: 4, label: '4 Players', rate: '₹200/hr' },
                        ].map((p) => {
                          const isSelected = ps4PlayerCount === p.count;
                          return (
                            <button
                              key={p.count}
                              type="button"
                              onClick={() => setPs4PlayerCount(p.count)}
                              className={`py-2 px-1 rounded-xl text-center border transition-all cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                  : 'bg-white hover:bg-indigo-50/60 text-slate-700 border-slate-200'
                              }`}
                            >
                              <div className="text-xs font-black">{p.label}</div>
                              <div className={`text-[10px] font-mono font-bold ${isSelected ? 'text-indigo-100' : 'text-indigo-600'}`}>
                                {p.rate}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Start Time Section */}
                  <div className="space-y-2">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 font-mono">
                      Start Time (Defaults to Current Time)
                    </label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[
                        { id: 'now', label: 'Now' },
                        { id: '-15m', label: '-15 mins' },
                        { id: '-30m', label: '-30 mins' },
                        { id: '-1h', label: '-1 hour' },
                        { id: 'custom', label: 'Custom' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setAssignStartTimePreset(item.id as any)}
                          className={`py-1.5 px-1 rounded-lg text-xs font-bold transition-all border cursor-pointer text-center ${
                            assignStartTimePreset === item.id
                              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {assignStartTimePreset === 'custom' && (
                      <div className="pt-1 flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-600">Enter Start Time:</span>
                        <input
                          type="time"
                          value={assignCustomStartTime}
                          onChange={(e) => setAssignCustomStartTime(e.target.value)}
                          className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                        />
                      </div>
                    )}
                    <p className="text-[10px] text-slate-400 font-mono">
                      {assignStartTimePreset === 'now' 
                        ? 'Starts now for current hour/time.' 
                        : 'Retroactive start timestamp for games that started earlier.'}
                    </p>
                  </div>

                  {/* End Time / Duration Section */}
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 font-mono">
                      End Time / Duration (Optional)
                    </label>
                    <div className="grid grid-cols-6 gap-1.5">
                      {[
                        { id: 'open', label: 'Live Timer' },
                        { id: '30m', label: '30m' },
                        { id: '1h', label: '1h' },
                        { id: '1.5h', label: '1.5h' },
                        { id: '2h', label: '2h' },
                        { id: 'custom', label: 'Custom' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setAssignDurationPreset(item.id as any)}
                          className={`py-1.5 px-1 rounded-lg text-xs font-bold transition-all border cursor-pointer text-center ${
                            assignDurationPreset === item.id
                              ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {assignDurationPreset === 'custom' && (
                      <div className="pt-1 flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-600">Enter End Time:</span>
                        <input
                          type="time"
                          value={assignCustomEndTime}
                          onChange={(e) => setAssignCustomEndTime(e.target.value)}
                          className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                        />
                      </div>
                    )}

                    {/* Cost Preview */}
                    {(() => {
                      const { durationMins } = computeAssignTimes();
                      let rate = assignTableSelected.ratePerHour || (assignTableSelected.gameType === 'PS4' ? 80 : assignTableSelected.gameType === 'MidSnooker' ? 220 : 160);
                      if (assignTableSelected.gameType === 'PS4') {
                        rate = ps4PlayerCount === 1 ? 80 : ps4PlayerCount === 2 ? 150 : 200;
                      }

                      if (durationMins > 0) {
                        const estimatedCost = Math.round((durationMins / 60) * rate);
                        return (
                          <div className="p-2.5 bg-blue-50 rounded-xl border border-blue-200 flex items-center justify-between text-xs text-blue-950 font-mono">
                            <span>Preset Duration: <strong>{durationMins} mins</strong></span>
                            <span>Estimated Cost: <strong className="text-blue-700 text-sm">₹{estimatedCost.toFixed(2)}</strong></span>
                          </div>
                        );
                      }
                      return (
                        <p className="text-[10px] text-slate-400 font-mono">
                          Timer will run live until stopped by staff at checkout.
                        </p>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowAssignTableModal(false);
                  setAssignTableSelected(null);
                }}
                className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex items-center gap-2">
                {assignTableSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      handleAssignTableToCustomer(
                        assignTableSelected.id,
                        assignTableSelected.gameType === 'PS4' ? ps4PlayerCount : 1
                      );
                    }}
                    disabled={assigningTableId !== null}
                    className="px-3.5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <span>Start Now</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!assignTableSelected || assigningTableId !== null}
                  onClick={() => {
                    if (!assignTableSelected) return;
                    const { startTimeStr, endTimeStr } = computeAssignTimes();
                    handleAssignTableToCustomer(
                      assignTableSelected.id,
                      assignTableSelected.gameType === 'PS4' ? ps4PlayerCount : 1,
                      startTimeStr,
                      endTimeStr
                    );
                  }}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 active:scale-95 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer flex items-center gap-2"
                >
                  {assigningTableId === assignTableSelected?.id ? (
                    <span>Starting Table...</span>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-white" />
                      <span>Start Table</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: ADD ORDER MODAL */}
      {showAddOrderModal && customerData && (
        <AddOrderModal
          sessionId={activeVisit?.id || selectedVisit?.id || ''}
          customerId={customerData.customer.id}
          onClose={() => setShowAddOrderModal(false)}
          onSuccess={() => {
            setShowAddOrderModal(false);
            if (selectedPhone) loadCustomerHistory(selectedPhone);
          }}
        />
      )}

      {/* MODAL 4: RECORD PAYMENT MODAL */}
      {showRecordPaymentModal && (activeVisit || selectedVisit || paymentSessionTarget) && (
        <RecordPaymentModal
          sessionId={paymentSessionTarget?.sessionId || activeVisit?.id || selectedVisit?.id || ''}
          maxAmount={paymentSessionTarget?.maxAmount ?? (activeVisitBalanceDue > 0 ? activeVisitBalanceDue : netBalanceDueNow)}
          onClose={() => {
            setShowRecordPaymentModal(false);
            setPaymentSessionTarget(null);
          }}
          onSuccess={() => {
            setShowRecordPaymentModal(false);
            setPaymentSessionTarget(null);
            if (selectedPhone) loadCustomerHistory(selectedPhone);
          }}
        />
      )}

      {/* MODAL 5: SETTLE OUTSTANDING BALANCE MODAL (Full / Partial Amount) */}
      {showSettleModal && customerData && (
        <CustomerSettleBalanceModal
          customer={{
            id: customerData.customer.id,
            name: customerData.customer.name,
            phone: customerData.customer.phone,
            currentCreditDue: customerData.customer.currentCreditDue ?? customerData.customer.currentUdharDue,
          }}
          onClose={() => setShowSettleModal(false)}
          onSuccess={async () => {
            setShowSettleModal(false);
            if (selectedPhone) {
              await loadCustomerHistory(selectedPhone);
            }
          }}
        />
      )}

      {/* MODAL 6: OUTSTANDING BALANCE BREAKDOWN OR SETTLEMENT HISTORY */}
      {showUdharBreakdown && customerData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden animate-in zoom-in-95 flex flex-col max-h-[88vh]">
            
            {/* Header tailored to the opened view (Breakdown vs History) */}
            <div className="p-5 border-b border-slate-100 flex items-start justify-between bg-slate-50/70">
              <div className="flex items-center gap-3">
                {udharModalTab === 'balances' ? (
                  <div className="w-10 h-10 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center border border-rose-200 shadow-2xs">
                    <Coins className="w-5 h-5" />
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center border border-emerald-200 shadow-2xs">
                    <Clock className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-base text-slate-900 font-display">
                    {udharModalTab === 'balances'
                      ? 'Outstanding Balance Breakdown'
                      : 'Debt Settlement History'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                    {udharModalTab === 'balances' ? (
                      <>
                        <span>Total Unpaid: <strong className="text-rose-700 font-display font-black">₹{customerData.customer.currentUdharDue.toFixed(2)}</strong></span>
                        <span>•</span>
                        <span>{getUdharBreakdownList().length} unpaid record{getUdharBreakdownList().length === 1 ? '' : 's'}</span>
                      </>
                    ) : (
                      <>
                        <span>Total Settled: <strong className="text-emerald-700 font-display font-black">₹{(customerData.customer.totalCreditSettledLifetime || 0).toFixed(2)}</strong></span>
                        <span>•</span>
                        <span>{customerData.customer.debtSettlementHistory?.length || 0} payment{(customerData.customer.debtSettlementHistory?.length || 0) === 1 ? '' : 's'}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowUdharBreakdown(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-header instruction */}
            <div className="px-5 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-500 flex items-center gap-2">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {udharModalTab === 'balances'
                  ? 'Click any unpaid visit to jump to its date and inspect the full bill.'
                  : 'Complete audit log of every payment made towards settling credit balances.'}
              </span>
            </div>

            {/* CONTENT */}
            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              {udharModalTab === 'balances' ? (
                getUdharBreakdownList().length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2 opacity-80" />
                    <p className="text-sm font-bold text-slate-700">All Clear!</p>
                    <p className="text-xs text-slate-500 mt-0.5">No outstanding credit records for this customer.</p>
                  </div>
                ) : (
                  getUdharBreakdownList().map((item, idx) => {
                    const due = item.due ?? Math.max(0, item.amount - (item.settledAmount || 0));
                    const settled = item.settledAmount || 0;
                    const isPartiallySettled = settled > 0 && due > 0;

                    return (
                      <div
                        key={`${item.id}-${idx}`}
                        onClick={() => handleJumpToUdharVisit({ date: item.date, visitId: item.sessionId })}
                        className="p-4 rounded-2xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 bg-white shadow-2xs hover:shadow-xs transition-all cursor-pointer flex items-center justify-between gap-4 group"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-xl bg-slate-100 group-hover:bg-blue-600 text-slate-700 group-hover:text-white flex items-center justify-center font-bold text-xs font-mono transition-colors shrink-0 mt-0.5 shadow-2xs">
                            {item.visitNumber ? `V${item.visitNumber}` : 'CR'}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900 group-hover:text-blue-950 transition-colors">
                                {item.formattedDate}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 group-hover:bg-blue-100 text-slate-700 group-hover:text-blue-800 font-mono transition-colors">
                                {item.visitNumber ? `Visit ${item.visitNumber}` : 'Manual Credit'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 font-mono mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="flex items-center gap-1"><Clock className="w-3 h-3 text-slate-400" /> {item.timeStr}</span>
                              {item.notes && (
                                <>
                                  <span>•</span>
                                  <span className="text-slate-600">{item.notes}</span>
                                </>
                              )}
                              {typeof item.sessionTotal === 'number' && (
                                <>
                                  <span>•</span>
                                  <span>Bill: ₹{item.sessionTotal.toFixed(2)}</span>
                                </>
                              )}
                            </p>
                            {isPartiallySettled && (
                              <p className="text-[11px] text-slate-500 font-mono mt-1">
                                Original Credit: <span className="line-through text-slate-400">₹{item.amount.toFixed(2)}</span> • Remaining Due: <strong className="text-rose-700 font-bold">₹{due.toFixed(2)}</strong>
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-black text-rose-700 font-display">
                            ₹{due.toFixed(2)}
                          </div>
                          {isPartiallySettled ? (
                            <div className="text-[10px] text-emerald-700 font-mono font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 mt-0.5">
                              -₹{settled.toFixed(2)} Paid Off
                            </div>
                          ) : (
                            <span className="text-[10px] text-rose-500 font-mono font-medium block">
                              Unpaid
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 group-hover:text-blue-800 mt-1">
                            <span>Open Visit</span>
                            <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                          </span>
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                /* TAB 2: SETTLEMENT HISTORY */
                !customerData.customer.debtSettlementHistory || customerData.customer.debtSettlementHistory.length === 0 ? (
                  <div className="py-12 text-center text-slate-400">
                    <Clock className="w-10 h-10 text-slate-300 mx-auto mb-2 opacity-80" />
                    <p className="text-sm font-bold text-slate-700">No Settlement History</p>
                    <p className="text-xs text-slate-500 mt-0.5">No debt payments have been recorded for this customer yet.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {customerData.customer.debtSettlementHistory.map((sh, idx) => (
                      <div
                        key={`sh-${sh.id}-${idx}`}
                        className="p-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/30 hover:bg-emerald-50/70 shadow-2xs transition-all flex items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 shadow-2xs">
                            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">
                                {sh.formattedDate}
                              </span>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-mono">
                                {sh.method}
                              </span>
                              <span className="text-[10px] text-slate-500 font-mono">
                                at {sh.timeStr}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-700">{sh.context}</span>
                              {sh.visitId && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowUdharBreakdown(false);
                                    handleJumpToUdharVisit({ date: sh.date, visitId: sh.visitId });
                                  }}
                                  className="text-[11px] text-blue-600 hover:underline font-bold cursor-pointer inline-flex items-center gap-0.5"
                                >
                                  <span>View Visit Receipt</span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-black text-emerald-700 font-display">
                            +₹{sh.amount.toFixed(2)}
                          </div>
                          <span className="text-[10px] font-bold text-emerald-600 block mt-0.5">
                            ✓ Applied to Debt
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowUdharBreakdown(false)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-200/50 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>

              {customerData.customer.currentUdharDue > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowUdharBreakdown(false);
                    setShowSettleModal(true);
                  }}
                  className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Settle Outstanding Balance (₹{customerData.customer.currentUdharDue.toFixed(2)}) →</span>
                </button>
              )}
            </div>

          </div>
        </div>
      )}

      {/* MODAL 7: VISIT PAYMENT & CLOSE (Full / Partial Payment with Udhar) */}
      {paymentCloseModal && paymentCloseModal.open && customerData && (
        <VisitPaymentCloseModal
          visitId={paymentCloseModal.visitId}
          customerName={customerData.customer.name}
          customerId={customerData.customer.id}
          customerPhone={customerData.customer.phone}
          visitTotal={paymentCloseModal.visitTotal}
          previousCreditDue={paymentCloseModal.previousCreditDue ?? 0}
          advanceBalance={customerData.customer.advanceBalance || 0}
          initialMode={paymentCloseModal.mode}
          isClosedVisit={paymentCloseModal.isClosedVisit}
          isUnsettledWalkin={paymentCloseModal.isUnsettledWalkin}
          onClose={() => setPaymentCloseModal(null)}
          onOpenRegisterWalkin={() => setShowRegisterWalkinModal(true)}
          onSuccess={async () => {
            setPaymentCloseModal(null);
            if (selectedPhone) {
              await loadCustomerHistory(selectedPhone);
            }
          }}
        />
      )}

      {/* MODAL 8: TRANSFER TABLE PLAY (Loser Pays) */}
      {transferTargetPlay && customerData && (
        <TransferTableModal
          tablePlay={transferTargetPlay}
          currentCustomer={customerData.customer}
          onClose={() => setTransferTargetPlay(null)}
          onSuccess={async () => {
            setTransferTargetPlay(null);
            if (selectedPhone) {
              await loadCustomerHistory(selectedPhone);
            }
          }}
        />
      )}

      {/* MODAL 9: SPLIT TABLE PLAY (Multi-player Split) */}
      {splitTargetPlay && customerData && (
        <SplitTableModal
          tablePlay={splitTargetPlay}
          currentCustomer={customerData.customer}
          onClose={() => setSplitTargetPlay(null)}
          onSuccess={async () => {
            setSplitTargetPlay(null);
            if (selectedPhone) {
              await loadCustomerHistory(selectedPhone);
            }
          }}
        />
      )}

      {/* MODAL 10: REGISTER WALKIN CUSTOMER (UPGRADE TO PERMANENT MEMBER) */}
      {(registerWalkinTarget || (showRegisterWalkinModal && customerData)) && (
        <RegisterWalkinModal
          customerId={registerWalkinTarget ? registerWalkinTarget.id : customerData!.customer.id}
          currentName={registerWalkinTarget ? registerWalkinTarget.name : customerData!.customer.name}
          currentFirstName={registerWalkinTarget ? registerWalkinTarget.firstName : customerData!.customer.firstName}
          currentLastName={registerWalkinTarget ? registerWalkinTarget.lastName : customerData!.customer.lastName}
          currentWalkinPhone={registerWalkinTarget ? registerWalkinTarget.phone : customerData!.customer.phone}
          onClose={() => {
            setShowRegisterWalkinModal(false);
            setRegisterWalkinTarget(null);
          }}
          onSuccess={async (updatedCustomer) => {
            setShowRegisterWalkinModal(false);
            setRegisterWalkinTarget(null);
            const newPhone = updatedCustomer.phone;
            if (selectedPhone) {
              setSelectedPhone(newPhone);
              router.push(`/customers?phone=${encodeURIComponent(newPhone)}`);
              await loadCustomerHistory(newPhone);
            }
            await loadCustomers(searchQuery.trim());
          }}
        />
      )}

      {/* MODAL 11: ADD ADVANCE PAYMENT (Upfront Deposit) */}
      {showAdvanceModal && customerData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 font-display">
                    Record Advance Payment
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {customerData.customer.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdvancePayment} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Advance Payment Amount
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 font-mono">
                    ₹
                  </span>
                  <input
                    id="advance-payment-amount"
                    name="advanceAmount"
                    type="number"
                    step="any"
                    min="1"
                    autoFocus
                    placeholder="e.g. 500"
                    value={advanceInputAmount}
                    onChange={(e) => setAdvanceInputAmount(e.target.value)}
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-all"
                  />
                </div>
              </div>

              {/* Quick Fill Preset Buttons */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-400 font-medium">Quick fill:</span>
                {[100, 200, 500, 1000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAdvanceInputAmount(String(preset))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 border border-transparent text-slate-700 text-xs font-mono font-bold transition-all cursor-pointer"
                  >
                    ₹{preset}
                  </button>
                ))}
              </div>

              {/* Payment Method Selector */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider font-mono">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAdvanceInputMethod('Cash')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      advanceInputMethod === 'Cash'
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Cash</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdvanceInputMethod('UPI')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      advanceInputMethod === 'UPI'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>UPI / Online</span>
                  </button>
                </div>
              </div>

              {/* Optional Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Notes (Optional)
                </label>
                <input
                  id="advance-payment-notes"
                  name="advanceNotes"
                  type="text"
                  placeholder="e.g. Upfront advance for cafe & games"
                  value={advanceNotes}
                  onChange={(e) => setAdvanceNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all"
                />
              </div>

              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <p className="font-semibold">Upfront advance handling:</p>
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  This deposit is credited directly to the customer's tab. As orders and games are added, costs deduct against it. Any unused surplus can be refunded on checkout or saved to their wallet for future visits!
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAdvanceModal(false)}
                  disabled={advanceSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={advanceSubmitting || !advanceInputAmount || parseFloat(advanceInputAmount) <= 0}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-600 active:scale-95 disabled:bg-slate-300 disabled:cursor-not-allowed shadow-2xs transition-all flex items-center gap-2 cursor-pointer"
                >
                  {advanceSubmitting ? (
                    <span>Recording...</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      <span>Record ₹{parseFloat(advanceInputAmount || '0').toFixed(2)} Advance</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 12: ADD CUSTOM AMOUNT (Extra Visit Charge + Optional Note) */}
      {showCustomAmountModal && customerData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center font-bold">
                  <Coins className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 font-display">
                    Add Custom Amount
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {customerData.customer.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomAmountModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCustomAmount} className="p-6 space-y-4">
              {customAmountError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{customAmountError}</span>
                </div>
              )}

              <div>
                <label htmlFor="custom-visit-amount" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Custom Amount (₹) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 font-mono">
                    ₹
                  </span>
                  <input
                    id="custom-visit-amount"
                    name="customAmount"
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    autoFocus
                    placeholder="e.g. 150"
                    value={customAmountInput}
                    onChange={(e) => {
                      setCustomAmountInput(e.target.value);
                      setCustomAmountError('');
                    }}
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white font-mono font-bold text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600 transition-all"
                  />
                </div>
              </div>

              {/* Quick Fill Preset Chips */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-400 font-medium">Quick fill:</span>
                {[50, 100, 200, 500].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setCustomAmountInput(String(preset));
                      setCustomAmountError('');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200 border border-transparent text-slate-700 text-xs font-mono font-bold transition-all cursor-pointer"
                  >
                    ₹{preset}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="custom-visit-note" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Note <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  id="custom-visit-note"
                  name="customAmountNote"
                  type="text"
                  maxLength={200}
                  placeholder="e.g. Extra controller, cue tip, tournament entry..."
                  value={customNoteInput}
                  onChange={(e) => setCustomNoteInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600 transition-all"
                />
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
                <p className="font-semibold">Added to Visit Bill:</p>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  This charge is added directly to the customer&apos;s current visit bill alongside tables and items, and any note appears underneath it on the receipt.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowCustomAmountModal(false)}
                  disabled={customAmountSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={customAmountSubmitting || !customAmountInput || parseFloat(customAmountInput) <= 0}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 active:scale-95 disabled:bg-slate-300 disabled:cursor-not-allowed shadow-2xs transition-all flex items-center gap-2 cursor-pointer"
                >
                  {customAmountSubmitting ? (
                    <span>Adding...</span>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-amber-100" />
                      <span>Add ₹{(parseFloat(customAmountInput || '0') || 0).toFixed(2)} to Visit</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT CUSTOMER DETAILS / DELETE MODAL */}
      {editCustomerTarget && (
        <EditCustomerModal
          customer={editCustomerTarget}
          onClose={() => setEditCustomerTarget(null)}
          onSaved={async () => {
            setEditCustomerTarget(null);
            await loadCustomers(searchQuery.trim());
            if (selectedPhone) {
              await loadCustomerHistory(selectedPhone);
            }
          }}
          onDeleted={async () => {
            const wasViewingDeleted = selectedPhone === editCustomerTarget.phone;
            setEditCustomerTarget(null);
            await loadCustomers(searchQuery.trim());
            if (wasViewingDeleted) {
              setSelectedPhone(null);
              setCustomerData(null);
              router.push('/customers');
            }
          }}
        />
      )}
    </div>
  );
}

export default function CustomerHistoryPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-slate-600" />
      </div>
    }>
      <CustomerPageContent />
    </Suspense>
  );
}
