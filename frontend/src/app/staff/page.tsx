'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import {
  Wallet,
  Plus,
  RefreshCw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  UserPlus,
  Calendar,
  Edit3,
  Trash2,
  Phone,
  Eye,
  X,
  Banknote,
  Clock,
  ChevronDown,
  Users,
  History
} from 'lucide-react';
import { EmployeeFormModal, EditableEmployee } from '../../components/staff/EmployeeFormModal';
import { EmployeeProfileModal } from '../../components/staff/EmployeeProfileModal';

interface QuickEmployee {
  id: number;
  empCode: string;
  name: string;
  roleTitle: string;
}

interface QuickEntryItem {
  id: number;
  empId: number;
  amount: number;
  type: 'salary' | 'advance' | 'drawer_cash';
  paymentMethod: string;
  payoutDate: string;
  salaryMonth: string;
  note?: string | null;
  recordedBy: string;
  employee: QuickEmployee;
}

interface QuickAttendanceSummary {
  empId: number;
  name: string;
  empCode: string;
  activeMonth?: string;
  monthlyLeaveAllocated: number;
  leavesUsed: number;
  freeLeavesRemaining: number;
  absentCount: number;
  halfDayCount: number;
  leaveCount: number;
}

interface QuickAttendanceRecord {
  id: number;
  empId: number;
  date: string;
  status: 'absent' | 'half_day' | 'leave';
  note?: string | null;
  markedBy: string;
  employee: {
    id: number;
    empCode: string;
    name: string;
  };
}

interface QuickLogResponse {
  month: string;
  isAdmin: boolean;
  employees: QuickEmployee[];
  entries: QuickEntryItem[];
  attendanceSummary?: QuickAttendanceSummary[];
  attendanceRecords?: QuickAttendanceRecord[];
  summary: {
    totalTaken: number;
    totalDrawerCash: number;
    totalAdvance: number;
    totalSalary?: number;
    entriesCount: number;
    byEmployee: {
      empId: number;
      empCode: string;
      name: string;
      roleTitle: string;
      drawerCashTotal: number;
      advanceTotal: number;
      salaryTotal: number;
      totalTaken: number;
      entriesCount: number;
    }[];
  };
}

interface SalaryPayoutSummary {
  id: number;
  amount: number;
  payoutDate: string;
  paymentMethod: string;
  note?: string | null;
  recordedBy: string;
}

interface OverviewEmployee extends EditableEmployee {
  displayMonth?: string;
  previousSettledMonth?: string | null;
  previousSettledSalaryTotal?: number;
  previousSettledPaidDate?: string | null;
  todayStatus: 'present' | 'absent' | 'half_day' | 'leave' | null;
  salaryPayoutsThisMonth?: SalaryPayoutSummary[];
  monthSummary: {
    monthlySalary: number;
    monthlyLeaveAllocated: number;
    daysInMonth: number;
    dailyRate: number;
    totalAbsenceDays: number;
    chargeableAbsentDays: number;
    freeLeavesRemaining: number;
    leaveDeduction: number;
    netSalaryAfterLeave: number;
    salaryPaid: number;
    advanceTaken: number;
    drawerCashTaken: number;
    totalDeductionsTaken: number;
    totalSpent: number;
    remainingPayable: number;
    overdrawnAmount: number;
    attendanceStats: {
      present: number;
      absent: number;
      halfDay: number;
      leave: number;
      totalAbsenceDays: number;
      markedDays: number;
    };
  };
}

interface OverviewResponse {
  month: string;
  todayDate: string;
  totals: {
    activeEmployees: number;
    totalEmployees: number;
    totalBasePayroll: number;
    totalLeaveDeduction: number;
    totalSalaryPaid: number;
    totalAdvances: number;
    totalDrawerCash: number;
    totalSpent: number;
    totalRemainingPayable: number;
  };
  salaryHistory?: QuickEntryItem[];
  employees: OverviewEmployee[];
}

type ActiveTab = 'staff' | 'expense' | 'attendance' | 'history';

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

const ENTRY_TYPE_BADGES: Record<string, { label: string; cls: string }> = {
  drawer_cash: { label: 'Cash', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  advance: { label: 'Mid-Month Need', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  salary: { label: 'Salary', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};

const ATT_STATUS_BADGES: Record<'absent' | 'half_day' | 'leave', { label: string; cls: string }> = {
  absent: { label: 'Absent', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  half_day: { label: 'Half Day', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  leave: { label: 'Leave', cls: 'bg-blue-50 text-blue-700 border-blue-200' }
};

function StaffManagementContent() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  const isAdmin = Boolean(user && ['owner', 'admin'].includes((user.role || '').toLowerCase()));

  const todayIst = getCurrentIstDate();
  const [selectedMonth, setSelectedMonth] = useState(todayIst.slice(0, 7));
  const [filterEmpId, setFilterEmpId] = useState<number | 'all'>('all');
  const [activeTab, setActiveTab] = useState<ActiveTab>('expense');
  const tabInitRef = useRef(false);

  const [quickLog, setQuickLog] = useState<QuickLogResponse | null>(null);
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Quick Entry Form State (Expense Tab)
  const [formEmpId, setFormEmpId] = useState<string>('');
  const [formType, setFormType] = useState<'drawer_cash' | 'advance'>('drawer_cash');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState(todayIst);
  const [formMethod, setFormMethod] = useState('Drawer Cash');
  const [formNote, setFormNote] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [submittingEntry, setSubmittingEntry] = useState(false);
  const entrySubmittingRef = useRef(false);

  // Pay Salary Modal State (Admin only)
  const [paySalaryTarget, setPaySalaryTarget] = useState<OverviewEmployee | null>(null);
  const [paySalAmount, setPaySalAmount] = useState('');
  const [paySalDate, setPaySalDate] = useState(todayIst);
  const [paySalMonth, setPaySalMonth] = useState(todayIst.slice(0, 7));
  const [paySalMethod, setPaySalMethod] = useState('Cash');
  const [paySalNote, setPaySalNote] = useState('');
  const [paySalError, setPaySalError] = useState('');
  const [submittingPaySal, setSubmittingPaySal] = useState(false);
  const paySalSubmittingRef = useRef(false);
  const [salaryHistoryFilterEmpId, setSalaryHistoryFilterEmpId] = useState<number | 'all'>('all');

  // Admin Modals
  const [showEmpForm, setShowEmpForm] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EditableEmployee | null>(null);
  const [profileEmpId, setProfileEmpId] = useState<number | null>(null);
  const [editingEntry, setEditingEntry] = useState<QuickEntryItem | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editType, setEditType] = useState<'drawer_cash' | 'advance' | 'salary'>('drawer_cash');
  const [editDate, setEditDate] = useState('');
  const [editSalaryMonth, setEditSalaryMonth] = useState('');
  const [editMethod, setEditMethod] = useState('Cash');
  const [editNote, setEditNote] = useState('');
  const [savingEditEntry, setSavingEditEntry] = useState(false);

  // Shared Attendance Form State
  const [attEmpId, setAttEmpId] = useState<string>('');
  const [attDate, setAttDate] = useState(todayIst);
  const [attStatus, setAttStatus] = useState<'absent' | 'half_day' | 'leave'>('absent');
  const [attNote, setAttNote] = useState('');
  const [submittingAtt, setSubmittingAtt] = useState(false);
  const [attSuccess, setAttSuccess] = useState('');
  const [attError, setAttError] = useState('');
  const attSubmittingRef = useRef(false);

  const selectedAttStats = (quickLog?.attendanceSummary || []).find((a) => String(a.empId) === attEmpId) || null;
  const selectedAttCanUseLeave = (selectedAttStats?.freeLeavesRemaining ?? 0) > 0;

  useEffect(() => {
    if (attStatus === 'leave' && selectedAttStats && !selectedAttCanUseLeave) {
      setAttStatus('absent');
    }
  }, [attEmpId, selectedAttCanUseLeave, attStatus, selectedAttStats]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    } else if (!authLoading && user) {
      if (!tabInitRef.current) {
        tabInitRef.current = true;
        setActiveTab(isAdmin ? 'staff' : 'expense');
      } else if (!isAdmin && (activeTab === 'staff' || activeTab === 'history')) {
        setActiveTab('expense');
      }
    }
  }, [authLoading, user, isAdmin, activeTab, router]);

  useEffect(() => {
    const qEmpId = searchParams?.get('empId');
    if (qEmpId && isAdmin) {
      const parsed = parseInt(qEmpId, 10);
      if (!isNaN(parsed)) setProfileEmpId(parsed);
    }
  }, [searchParams, isAdmin]);

  const loadData = async (silent = false) => {
    if (!user) return;
    try {
      if (!silent) setLoading(true);
      else setRefreshing(true);

      const empQuery = filterEmpId !== 'all' ? `&empId=${filterEmpId}` : '';
      const quickPromise = api.get(`/employees/quick-log?month=${encodeURIComponent(selectedMonth)}${empQuery}`);
      const overviewPromise = isAdmin
        ? api.get(`/employees/overview?month=${encodeURIComponent(selectedMonth)}`)
        : Promise.resolve(null);

      const [qRes, oRes] = await Promise.all([quickPromise, overviewPromise]);
      setQuickLog(qRes);
      setOverview(oRes);

      if (!formEmpId && qRes?.employees?.length > 0) {
        setFormEmpId(String(qRes.employees[0].id));
      }
      if (!attEmpId && qRes?.employees?.length > 0) {
        setAttEmpId(String(qRes.employees[0].id));
      }
    } catch (err) {
      console.error('Failed to load staff management data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      loadData(false);
    }
  }, [authLoading, user, selectedMonth, filterEmpId, isAdmin]);

  const handleTypeSelect = (nextType: 'drawer_cash' | 'advance') => {
    setFormType(nextType);
    if (nextType === 'drawer_cash') setFormMethod('Drawer Cash');
    else if (formMethod === 'Drawer Cash') setFormMethod('Cash');
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (entrySubmittingRef.current || submittingEntry) return;
    setFormError('');
    setFormSuccess('');

    const parsedEmpId = parseInt(formEmpId, 10);
    const parsedAmount = parseFloat(formAmount);

    if (isNaN(parsedEmpId) || parsedEmpId <= 0) {
      setFormError('Please select an employee.');
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setFormError('Please enter a valid amount greater than ₹0.');
      return;
    }

    entrySubmittingRef.current = true;
    setSubmittingEntry(true);

    try {
      const submittedType = isAdmin ? formType : 'drawer_cash';
      const submittedMethod = isAdmin ? formMethod : 'Drawer Cash';
      const submittedSalaryMonth = formDate ? formDate.slice(0, 7) : selectedMonth;
      const created = await api.post('/employees/quick-entry', {
        empId: parsedEmpId,
        amount: parsedAmount,
        type: submittedType,
        payoutDate: formDate,
        salaryMonth: submittedSalaryMonth,
        paymentMethod: submittedMethod,
        note: formNote.trim() || undefined
      });
      setFormAmount('');
      setFormNote('');
      const rolledHint =
        created.salaryMonth && created.salaryMonth !== submittedSalaryMonth
          ? ` (added to ${formatMonthLabel(created.salaryMonth)} payroll)`
          : '';
      setFormSuccess(
        `Saved ₹${created.amount.toLocaleString('en-IN')} for ${created.employee.name}${rolledHint}`
      );
      setTimeout(() => setFormSuccess(''), 4000);
      await loadData(true);
    } catch (err: any) {
      setFormError(err.message || 'Failed to record entry');
    } finally {
      entrySubmittingRef.current = false;
      setSubmittingEntry(false);
    }
  };

  const handleMarkAbsenceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (attSubmittingRef.current || submittingAtt) return;
    setAttError('');
    setAttSuccess('');

    const parsedEmpId = parseInt(attEmpId, 10);
    if (isNaN(parsedEmpId) || parsedEmpId <= 0) {
      setAttError('Please select an employee.');
      return;
    }

    attSubmittingRef.current = true;
    setSubmittingAtt(true);
    try {
      await api.post(`/employees/${parsedEmpId}/attendance`, {
        date: attDate,
        status: attStatus,
        note: attNote.trim() || undefined
      });
      const targetName = quickEmployees.find((emp) => emp.id === parsedEmpId)?.name || 'Employee';
      const label = attStatus === 'half_day' ? 'Half Day' : attStatus === 'leave' ? 'Leave' : 'Absent';
      setAttNote('');
      setAttSuccess(`Marked ${targetName} as ${label} on ${formatShortDate(attDate)}`);
      setTimeout(() => setAttSuccess(''), 3500);
      await loadData(true);
    } catch (err: any) {
      setAttError(err.message || 'Failed to save attendance');
    } finally {
      attSubmittingRef.current = false;
      setSubmittingAtt(false);
    }
  };

  const handleClearAttendance = async (rec: QuickAttendanceRecord) => {
    if (!isAdmin) return;
    if (!confirm(`Reset ${rec.employee.name} on ${formatShortDate(rec.date)} back to Present?`)) return;
    try {
      await api.post(`/employees/${rec.empId}/attendance`, {
        date: rec.date,
        status: 'present'
      });
      await loadData(true);
    } catch (err: any) {
      alert(err.message || 'Failed to reset attendance');
    }
  };

  const handleStartPaySalary = (emp: OverviewEmployee) => {
    const targetMonth = emp.displayMonth || selectedMonth;
    setPaySalaryTarget(emp);
    const suggested = emp.monthSummary.remainingPayable > 0
      ? emp.monthSummary.remainingPayable
      : 0;
    setPaySalAmount(suggested > 0 ? String(suggested) : '');
    setPaySalDate(todayIst);
    setPaySalMonth(targetMonth);
    setPaySalMethod('Cash');
    setPaySalNote(`Salary payout for ${targetMonth}`);
    setPaySalError('');
  };

  const handlePaySalarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySalaryTarget || paySalSubmittingRef.current || submittingPaySal) return;

    const parsedAmt = parseFloat(paySalAmount);
    if (isNaN(parsedAmt) || parsedAmt <= 0) {
      setPaySalError('Please enter a valid salary amount greater than ₹0.');
      return;
    }

    paySalSubmittingRef.current = true;
    setSubmittingPaySal(true);
    setPaySalError('');
    try {
      await api.post('/employees/quick-entry', {
        empId: paySalaryTarget.id,
        amount: parsedAmt,
        type: 'salary',
        payoutDate: paySalDate,
        salaryMonth: paySalMonth,
        paymentMethod: paySalMethod,
        note: paySalNote.trim() || `Salary payout for ${paySalMonth}`
      });
      setPaySalaryTarget(null);
      await loadData(true);
    } catch (err: any) {
      setPaySalError(err.message || 'Failed to record salary payout');
    } finally {
      paySalSubmittingRef.current = false;
      setSubmittingPaySal(false);
    }
  };

  const openEditEntry = (entry: QuickEntryItem) => {
    setEditingEntry(entry);
    setEditAmount(String(entry.amount));
    setEditType(entry.type);
    const dStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(entry.payoutDate));
    setEditDate(dStr);
    setEditSalaryMonth(entry.salaryMonth);
    setEditMethod(entry.paymentMethod);
    setEditNote(entry.note || '');
  };

  const handleSaveEditEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    try {
      setSavingEditEntry(true);
      await api.patch(`/employees/payouts/${editingEntry.id}`, {
        amount: parseFloat(editAmount),
        type: editType,
        payoutDate: editDate,
        salaryMonth: editSalaryMonth,
        paymentMethod: editMethod,
        note: editNote.trim() || null
      });
      setEditingEntry(null);
      await loadData(true);
    } catch (err: any) {
      alert(err.message || 'Failed to update entry');
    } finally {
      setSavingEditEntry(false);
    }
  };

  const handleDeleteEntry = async (entry: QuickEntryItem) => {
    if (!confirm(`Delete ₹${entry.amount} entry for ${entry.employee.name}?`)) return;
    try {
      await api.delete(`/employees/payouts/${entry.id}`);
      await loadData(true);
    } catch (err: any) {
      alert(err.message || 'Failed to delete entry');
    }
  };

  const handleArchiveOrDeleteEmp = async (emp: OverviewEmployee) => {
    const actionText = emp.isActive ? `Archive / remove ${emp.name}?` : `Remove ${emp.name}?`;
    if (!confirm(actionText)) return;
    try {
      await api.delete(`/employees/${emp.id}`);
      await loadData(true);
    } catch (err: any) {
      alert(err.message || 'Failed to remove employee');
    }
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="w-7 h-7 animate-spin text-slate-500" />
      </div>
    );
  }

  const quickEmployees = quickLog?.employees || [];
  const monthLabel = formatMonthLabel(selectedMonth);

  const tabs: { id: ActiveTab; label: string; icon: React.ReactNode; show: boolean }[] = [
    {
      id: 'staff',
      label: 'Staff & Salaries',
      icon: <Users className="w-4 h-4" />,
      show: isAdmin
    },
    {
      id: 'expense',
      label: isAdmin ? 'Cash & Advances' : 'Drawer Cash',
      icon: <Banknote className="w-4 h-4" />,
      show: true
    },
    {
      id: 'attendance',
      label: 'Attendance',
      icon: <Clock className="w-4 h-4" />,
      show: true
    },
    {
      id: 'history',
      label: 'Salary History',
      icon: <History className="w-4 h-4" />,
      show: isAdmin
    }
  ];

  const totalDeductionsSummary = overview
    ? overview.totals.totalLeaveDeduction + overview.totals.totalAdvances + overview.totals.totalDrawerCash
    : 0;

  return (
    <div className="min-h-screen bg-slate-50/70 pb-12">
      {/* Clean Header & Simple Navigation Tabs */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 pt-4 pb-3 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <h1 className="text-lg font-bold text-slate-900 font-display tracking-tight">
                Staff Management
              </h1>
            </div>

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
                onClick={() => loadData(true)}
                disabled={refreshing}
                className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                title="Refresh"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmployee(null);
                    setShowEmpForm(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Employee</span>
                </button>
              )}
            </div>
          </div>

          {/* Simple Segmented Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {tabs
              .filter((t) => t.show)
              .map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {/* ================================================================= */}
        {/* TAB 1: STAFF & SALARIES (ADMIN ONLY)                              */}
        {/* ================================================================= */}
        {isAdmin && activeTab === 'staff' && overview && (
          <div className="space-y-5">
            {/* Simple 4-Number Summary */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white p-4 rounded-2xl border border-slate-200">
                <p className="text-xs text-slate-500 font-medium">Active Staff</p>
                <p className="text-xl font-black text-slate-900 mt-1">{overview.totals.activeEmployees}</p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200">
                <p className="text-xs text-slate-500 font-medium">Deductions (Cash + Adv + Leaves)</p>
                <p className="text-xl font-black text-amber-700 mt-1">
                  ₹{totalDeductionsSummary.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-slate-200">
                <p className="text-xs text-slate-500 font-medium">Salary Payable</p>
                <p className="text-xl font-black text-blue-700 mt-1">
                  ₹{overview.totals.totalRemainingPayable.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="bg-slate-900 text-white p-4 rounded-2xl">
                <p className="text-xs text-slate-300 font-medium">Total Spent</p>
                <p className="text-xl font-black mt-1">
                  ₹{overview.totals.totalSpent.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            {overview.employees.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
                <p className="text-sm font-bold text-slate-700">No employees added yet</p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmployee(null);
                    setShowEmpForm(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" /> Add Employee
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {overview.employees.map((emp) => {
                  const s = emp.monthSummary;
                  const cardMonth = emp.displayMonth || overview.month;
                  const isRolled = Boolean(emp.previousSettledMonth && cardMonth !== overview.month);

                  return (
                    <div
                      key={emp.id}
                      className={`bg-white rounded-2xl border p-5 space-y-4 ${
                        emp.isActive ? 'border-slate-200' : 'border-slate-200 opacity-70'
                      }`}
                    >
                      {/* Clean Card Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm shrink-0">
                            {emp.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-bold text-slate-900 truncate">{emp.name}</h3>
                              {!emp.isActive && (
                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700">
                                  Archived
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <span>{emp.roleTitle}</span>
                              <span>•</span>
                              <span className="flex items-center gap-1">
                                <Phone className="w-3 h-3" /> {emp.phoneNumber}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEmployee(emp);
                              setShowEmpForm(true);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                            title="Edit employee"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveOrDeleteEmp(emp)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Archive / Remove employee"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Cycle Status Pills (Only when applicable) */}
                      {(isRolled || s.salaryPaid > 0) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {isRolled ? (
                            <>
                              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {formatMonthLabel(emp.previousSettledMonth!)} Paid (₹{(emp.previousSettledSalaryTotal || 0).toLocaleString('en-IN')})
                              </span>
                              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200">
                                Current Month: {formatMonthLabel(cardMonth)}
                              </span>
                            </>
                          ) : s.remainingPayable === 0 ? (
                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Salary Paid
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                              Partial Paid
                            </span>
                          )}
                        </div>
                      )}

                      {/* Simple Salary Ledger */}
                      <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-4 py-3 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-600">
                            Base Salary ({formatMonthLabel(cardMonth)})
                          </span>
                          <span className="font-bold text-slate-900">
                            ₹{s.monthlySalary.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>
                            Leaves ({s.totalAbsenceDays}/{s.monthlyLeaveAllocated} free
                            {s.chargeableAbsentDays > 0 ? ` • ${s.chargeableAbsentDays}d extra` : ''})
                          </span>
                          <span className={s.leaveDeduction > 0 ? 'font-bold text-rose-700' : 'text-slate-500'}>
                            {s.leaveDeduction > 0 ? `- ₹${s.leaveDeduction.toLocaleString('en-IN')}` : '₹0'}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Mid-Month Advances</span>
                          <span className={s.advanceTaken > 0 ? 'font-bold text-amber-800' : 'text-slate-500'}>
                            {s.advanceTaken > 0 ? `- ₹${s.advanceTaken.toLocaleString('en-IN')}` : '₹0'}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Cash from Drawer</span>
                          <span className={s.drawerCashTaken > 0 ? 'font-bold text-amber-800' : 'text-slate-500'}>
                            {s.drawerCashTaken > 0 ? `- ₹${s.drawerCashTaken.toLocaleString('en-IN')}` : '₹0'}
                          </span>
                        </div>
                        {s.salaryPaid > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Salary Paid</span>
                            <span className="font-bold">- ₹{s.salaryPaid.toLocaleString('en-IN')}</span>
                          </div>
                        )}
                        <div className="pt-2 border-t border-slate-200 flex justify-between items-center text-sm font-bold">
                          <span className={s.overdrawnAmount > 0 ? 'text-rose-700' : 'text-slate-900'}>
                            {s.overdrawnAmount > 0 ? 'Overdrawn' : 'Salary Payable'}
                          </span>
                          <span className={s.overdrawnAmount > 0 ? 'text-rose-700' : 'text-blue-700'}>
                            ₹{(s.overdrawnAmount > 0 ? s.overdrawnAmount : s.remainingPayable).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>

                      {/* Quiet Attendance Line */}
                      <p className="text-xs text-slate-500 px-0.5">
                        Attendance: Present {s.attendanceStats.present} • Half {s.attendanceStats.halfDay} • Absent {s.attendanceStats.absent} • Leave {s.attendanceStats.leave}
                      </p>

                      {/* Clean Action Buttons */}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setProfileEmpId(emp.id)}
                          className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Full Profile</span>
                        </button>
                        {emp.isActive && (
                          <button
                            type="button"
                            onClick={() => handleStartPaySalary(emp)}
                            className={`flex-1 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                              s.salaryPaid > 0 && s.remainingPayable === 0
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>
                              {s.salaryPaid > 0 && s.remainingPayable === 0
                                ? 'Paid ✓'
                                : isRolled
                                  ? `Pay Salary (${formatMonthLabel(cardMonth)})`
                                  : 'Pay Salary'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: EXPENSE / DRAWER CASH (SHARED CLEAN UI FOR ADMIN & USER)   */}
        {/* ================================================================= */}
        {activeTab === 'expense' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Simple Form */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
              <h2 className="text-base font-bold text-slate-900">
                {isAdmin ? 'Record Expense' : 'Cash Taken from Drawer'}
              </h2>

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

              {quickEmployees.length === 0 && !loading ? (
                <div className="p-5 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-500">
                  No active employees available.
                </div>
              ) : (
                <form onSubmit={handleQuickSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Employee
                    </label>
                    <div className="relative">
                      <select
                        required
                        value={formEmpId}
                        onChange={(e) => setFormEmpId(e.target.value)}
                        className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:border-slate-500 focus:outline-none cursor-pointer"
                      >
                        <option value="">Choose Employee</option>
                        {quickEmployees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                    </div>
                  </div>

                  {isAdmin && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Category
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleTypeSelect('drawer_cash')}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            formType === 'drawer_cash'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Cash from Drawer
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTypeSelect('advance')}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            formType === 'advance'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          Mid-Month Need
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={formAmount}
                        onChange={(e) => setFormAmount(e.target.value)}
                        placeholder="e.g. 500"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-900 focus:border-slate-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        value={formDate}
                        onChange={(e) => setFormDate(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  {isAdmin && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Payment Mode
                      </label>
                      <div className="relative">
                        <select
                          value={formMethod}
                          onChange={(e) => setFormMethod(e.target.value)}
                          className="w-full appearance-none pl-3.5 pr-9 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:border-slate-500 focus:outline-none cursor-pointer"
                        >
                          <option value="Drawer Cash">Drawer Cash</option>
                          <option value="Cash">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="Bank Transfer">Bank Transfer</option>
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Note (optional)
                    </label>
                    <input
                      type="text"
                      value={formNote}
                      onChange={(e) => setFormNote(e.target.value)}
                      placeholder="e.g. Food / Petrol"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 focus:border-slate-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingEntry || !formEmpId}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {submittingEntry ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>{submittingEntry ? 'Saving...' : 'Save Entry'}</span>
                  </button>
                </form>
              )}
            </div>

            {/* Right: Simple Log */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Cash Log — {monthLabel}
                  </h2>
                  {isAdmin && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Cash ₹{(quickLog?.summary.totalDrawerCash || 0).toLocaleString('en-IN')} • Advances ₹{(quickLog?.summary.totalAdvance || 0).toLocaleString('en-IN')} • Salaries ₹{(quickLog?.summary.totalSalary || 0).toLocaleString('en-IN')}
                    </p>
                  )}
                </div>

                <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold">
                  Total: ₹{(quickLog?.summary.totalTaken || 0).toLocaleString('en-IN')}
                </span>
              </div>

              {/* Employee Filter Chips */}
              {(quickLog?.summary.byEmployee?.length || 0) > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFilterEmpId('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                      filterEmpId === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All
                  </button>
                  {quickLog?.summary.byEmployee.map((eb) => (
                    <button
                      key={eb.empId}
                      type="button"
                      onClick={() => setFilterEmpId(filterEmpId === eb.empId ? 'all' : eb.empId)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        filterEmpId === eb.empId
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {eb.name}: ₹{eb.totalTaken.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>
              )}

              {/* Entry Rows */}
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1 flex-1">
                {loading ? (
                  <div className="py-12 flex justify-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin" />
                  </div>
                ) : (quickLog?.entries?.length || 0) === 0 ? (
                  <div className="py-12 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs text-slate-400">
                    No entries in {monthLabel}.
                  </div>
                ) : (
                  quickLog?.entries.map((entry) => {
                    const badge = ENTRY_TYPE_BADGES[entry.type] || ENTRY_TYPE_BADGES.drawer_cash;
                    return (
                      <div
                        key={entry.id}
                        className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {entry.employee.name}
                            </span>
                            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="text-xs text-slate-500">
                              {formatShortDate(entry.payoutDate)}
                            </span>
                            {entry.salaryMonth !== selectedMonth && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                                For {formatMonthLabel(entry.salaryMonth)} Salary
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            {entry.paymentMethod === 'Drawer Cash' ? 'Cash' : entry.paymentMethod}
                            {entry.note ? ` • ${entry.note}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-sm font-bold text-slate-900 mr-1">
                            ₹{entry.amount.toLocaleString('en-IN')}
                          </span>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditEntry(entry)}
                                title="Edit entry"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteEntry(entry)}
                                title="Delete entry"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: ATTENDANCE (SHARED SIMPLE 2-COLUMN VIEW FOR ADMIN & USER)  */}
        {/* ================================================================= */}
        {activeTab === 'attendance' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Mark Leave / Absent / Half Day */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Mark Leave / Absent
                </h2>
                {selectedAttStats && (
                  <span
                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${
                      selectedAttCanUseLeave
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {selectedAttStats.freeLeavesRemaining} / {selectedAttStats.monthlyLeaveAllocated} free left
                  </span>
                )}
              </div>

              {attSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{attSuccess}</span>
                </div>
              )}

              {attError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{attError}</span>
                </div>
              )}

              {quickEmployees.length === 0 && !loading ? (
                <div className="p-5 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-500">
                  No active employees available.
                </div>
              ) : (
                <form onSubmit={handleMarkAbsenceSubmit} className="space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Employee
                      </label>
                      <div className="relative">
                        <select
                          required
                          value={attEmpId}
                          onChange={(e) => setAttEmpId(e.target.value)}
                          className="w-full appearance-none pl-3 pr-8 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none cursor-pointer"
                        >
                          <option value="">Select</option>
                          {quickEmployees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        value={attDate}
                        onChange={(e) => e.target.value && setAttDate(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Status
                    </label>
                    <div className={`grid gap-2 ${selectedAttCanUseLeave ? 'grid-cols-3' : 'grid-cols-2'}`}>
                      <button
                        type="button"
                        onClick={() => setAttStatus('absent')}
                        className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          attStatus === 'absent'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        Absent (1d)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttStatus('half_day')}
                        className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          attStatus === 'half_day'
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        Half Day (0.5d)
                      </button>
                      {selectedAttCanUseLeave && (
                        <button
                          type="button"
                          onClick={() => setAttStatus('leave')}
                          className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            attStatus === 'leave'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          On Leave (1d)
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Reason (optional)
                    </label>
                    <input
                      type="text"
                      value={attNote}
                      onChange={(e) => setAttNote(e.target.value)}
                      placeholder="Optional note"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-800 focus:border-slate-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingAtt || !attEmpId}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {submittingAtt ? 'Saving...' : 'Mark Attendance'}
                  </button>
                </form>
              )}
            </div>

            {/* Right: Simple Leaves Taken Summary + Marked Dates */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900">
                  Leaves Taken — {monthLabel}
                </h2>
                <span className="px-3 py-1 rounded-xl bg-slate-900 text-white text-xs font-bold">
                  {(quickLog?.attendanceSummary || []).reduce((sum, a) => sum + a.leavesUsed, 0)} Days Total
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(quickLog?.attendanceSummary || []).map((st) => (
                  <div
                    key={st.empId}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">{st.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {st.freeLeavesRemaining}/{st.monthlyLeaveAllocated} free leaves left
                      </p>
                    </div>
                    <span className={`text-sm font-bold ${st.leavesUsed > st.monthlyLeaveAllocated ? 'text-rose-700' : 'text-slate-900'}`}>
                      {st.leavesUsed}d
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {(quickLog?.attendanceRecords?.length || 0) === 0 ? (
                  <div className="py-10 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                    All staff marked Present in {monthLabel}.
                  </div>
                ) : (
                  quickLog?.attendanceRecords?.map((rec) => {
                    const pill = ATT_STATUS_BADGES[rec.status] || ATT_STATUS_BADGES.absent;
                    return (
                      <div
                        key={rec.id}
                        className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-slate-900">{rec.employee.name}</span>
                          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${pill.cls}`}>
                            {pill.label}
                          </span>
                          <span className="text-xs text-slate-500">{formatShortDate(rec.date)}</span>
                          {rec.note && (
                            <span className="text-xs text-slate-400 truncate">• {rec.note}</span>
                          )}
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleClearAttendance(rec)}
                            title="Reset to Present"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: SALARY PAYMENT HISTORY (ALL MONTHS — ADMIN ONLY)           */}
        {/* ================================================================= */}
        {isAdmin && activeTab === 'history' && overview && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">
                Salary Payment History
              </h2>
              <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg">
                {(overview.salaryHistory || []).filter((sh) =>
                  salaryHistoryFilterEmpId === 'all' ? true : sh.empId === salaryHistoryFilterEmpId
                ).length} payouts
              </span>
            </div>

            {overview.employees.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSalaryHistoryFilterEmpId('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    salaryHistoryFilterEmpId === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All Staff
                </button>
                {overview.employees.map((emp) => (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() =>
                      setSalaryHistoryFilterEmpId(salaryHistoryFilterEmpId === emp.id ? 'all' : emp.id)
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      salaryHistoryFilterEmpId === emp.id
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {emp.name}
                  </button>
                ))}
              </div>
            )}

            {(() => {
              const filteredSalaries = (overview.salaryHistory || []).filter((sh) =>
                salaryHistoryFilterEmpId === 'all' ? true : sh.empId === salaryHistoryFilterEmpId
              );
              if (filteredSalaries.length === 0) {
                return (
                  <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-400">
                    No salary payments recorded yet.
                  </div>
                );
              }
              return (
                <div className="space-y-2">
                  {filteredSalaries.map((sp) => (
                    <div
                      key={sp.id}
                      className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {sp.employee.name}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {formatMonthLabel(sp.salaryMonth)} Paid
                          </span>
                          <span className="text-xs text-slate-500">
                            {formatShortDate(sp.payoutDate)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 truncate">
                          {sp.paymentMethod}{sp.note ? ` • ${sp.note}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-sm font-bold text-emerald-700 mr-1">
                          ₹{sp.amount.toLocaleString('en-IN')}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditEntry(sp)}
                          title="Edit payout"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(sp)}
                          title="Delete payout"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Add / Edit Employee Modal (Admin) */}
      {showEmpForm && (
        <EmployeeFormModal
          employee={editingEmployee}
          onClose={() => {
            setShowEmpForm(false);
            setEditingEmployee(null);
          }}
          onSuccess={() => {
            setShowEmpForm(false);
            setEditingEmployee(null);
            loadData(true);
          }}
        />
      )}

      {/* Full Individual Employee Profile Modal (Admin) */}
      {profileEmpId !== null && (
        <EmployeeProfileModal
          empId={profileEmpId}
          initialMonth={overview?.employees.find((e) => e.id === profileEmpId)?.displayMonth || selectedMonth}
          onClose={() => setProfileEmpId(null)}
          onEditEmployee={(emp) => {
            setProfileEmpId(null);
            setEditingEmployee(emp);
            setShowEmpForm(true);
          }}
          onDataChanged={() => loadData(true)}
        />
      )}

      {/* Pay Salary Modal (Admin) */}
      {paySalaryTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-emerald-50/70">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pay Salary — {paySalaryTarget.name}
                </h3>
                <p className="text-xs text-slate-500">
                  For {formatMonthLabel(paySalMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaySalaryTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePaySalarySubmit} className="p-5 space-y-3.5">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Base Salary</span>
                  <span className="font-bold text-slate-900">
                    ₹{paySalaryTarget.monthSummary.monthlySalary.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Leave Deduction</span>
                  <span className="font-bold">
                    - ₹{paySalaryTarget.monthSummary.leaveDeduction.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-amber-800">
                  <span>Advances + Drawer Cash</span>
                  <span className="font-bold">
                    - ₹{paySalaryTarget.monthSummary.totalDeductionsTaken.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Already Paid ({formatMonthLabel(paySalMonth)})</span>
                  <span className="font-bold">
                    - ₹{paySalaryTarget.monthSummary.salaryPaid.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-slate-200 flex justify-between font-bold text-blue-700 text-sm">
                  <span>Remaining Payable</span>
                  <span>₹{paySalaryTarget.monthSummary.remainingPayable.toLocaleString('en-IN')}</span>
                </div>
              </div>

              {paySalError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{paySalError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Pay Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={paySalAmount}
                    onChange={(e) => setPaySalAmount(e.target.value)}
                    placeholder="e.g. 15000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Payment Mode
                  </label>
                  <div className="relative">
                    <select
                      value={paySalMethod}
                      onChange={(e) => setPaySalMethod(e.target.value)}
                      className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Drawer Cash">Drawer Cash</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={paySalDate}
                    onChange={(e) => setPaySalDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Salary Month
                  </label>
                  <input
                    type="month"
                    value={paySalMonth}
                    onChange={(e) => e.target.value && setPaySalMonth(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Note
                </label>
                <input
                  type="text"
                  value={paySalNote}
                  onChange={(e) => setPaySalNote(e.target.value)}
                  placeholder="Salary payout note"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPaySalaryTarget(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPaySal}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {submittingPaySal ? 'Paying...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Payout / Cash Entry Modal (Admin) */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">
                Edit Entry — {editingEntry.employee.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditEntry} className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                  <div className="relative">
                    <select
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as any)}
                      className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white cursor-pointer"
                    >
                      <option value="drawer_cash">Cash from Drawer</option>
                      <option value="advance">Mid-Month Need</option>
                      <option value="salary">Monthly Salary</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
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
                  <label className="block text-xs font-semibold text-slate-600 mb-1">For Month</label>
                  <input
                    type="month"
                    value={editSalaryMonth}
                    onChange={(e) => setEditSalaryMonth(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Mode</label>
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
                  onClick={() => setEditingEntry(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditEntry}
                  className="flex-1 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingEditEntry ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function StaffManagementPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <Loader2 className="w-7 h-7 animate-spin text-slate-500" />
        </div>
      }
    >
      <StaffManagementContent />
    </Suspense>
  );
}
