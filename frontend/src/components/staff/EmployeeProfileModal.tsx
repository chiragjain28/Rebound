'use client';

import React, { useState, useEffect } from 'react';
import { api } from '../../lib/api';
import {
  X,
  Phone,
  Briefcase,
  Calendar,
  Wallet,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Coffee,
  AlertCircle,
  Edit3
} from 'lucide-react';
import { EditableEmployee } from './EmployeeFormModal';

interface PayoutRecord {
  id: number;
  empId: number;
  amount: number;
  type: 'salary' | 'advance' | 'drawer_cash';
  paymentMethod: string;
  payoutDate: string;
  salaryMonth: string;
  note?: string | null;
  recordedBy: string;
}

interface AttendanceRecord {
  id: number;
  empId: number;
  date: string;
  monthKey: string;
  status: 'present' | 'absent' | 'half_day' | 'leave';
  note?: string | null;
  markedBy: string;
}

interface ProfileResponse {
  month: string;
  employee: EditableEmployee;
  monthSummary: {
    monthlySalary: number;
    monthlyLeaveAllocated?: number;
    daysInMonth?: number;
    dailyRate?: number;
    totalAbsenceDays?: number;
    chargeableAbsentDays?: number;
    freeLeavesRemaining?: number;
    leaveDeduction?: number;
    netSalaryAfterLeave?: number;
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
      totalAbsenceDays?: number;
      markedDays: number;
    };
  };
  attendances: AttendanceRecord[];
  payouts: PayoutRecord[];
  monthWiseBreakdown: {
    month: string;
    salary: number;
    advance: number;
    drawerCash: number;
    total: number;
    count: number;
  }[];
  lifetimeTotals: {
    salaryPaid: number;
    advanceTaken: number;
    drawerCashTaken: number;
    totalExpense: number;
    entriesCount: number;
  };
}

interface EmployeeProfileModalProps {
  empId: number;
  initialMonth: string;
  onClose: () => void;
  onEditEmployee: (emp: EditableEmployee) => void;
  onDataChanged: () => void;
}

const TYPE_META: Record<string, { label: string; badgeClass: string }> = {
  salary: { label: 'Monthly Salary', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  advance: { label: 'Mid-Month Need', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  drawer_cash: { label: 'Cash', badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-300' }
};

const ATT_STATUS_META: Record<string, { short: string; label: string; cellClass: string }> = {
  present: { short: 'P', label: 'Present', cellClass: 'bg-emerald-50 border-emerald-300 text-emerald-800' },
  absent: { short: 'A', label: 'Absent', cellClass: 'bg-rose-50 border-rose-300 text-rose-800' },
  half_day: { short: '½', label: 'Half Day', cellClass: 'bg-amber-50 border-amber-300 text-amber-800' },
  leave: { short: 'L', label: 'Leave', cellClass: 'bg-blue-50 border-blue-300 text-blue-800' }
};

export const EmployeeProfileModal: React.FC<EmployeeProfileModalProps> = ({
  empId,
  initialMonth,
  onClose,
  onEditEmployee,
  onDataChanged
}) => {
  const [month, setMonth] = useState(initialMonth);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | 'salary' | 'advance' | 'drawer_cash'>('all');
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Selected calendar day for marking attendance
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [attNote, setAttNote] = useState('');
  const [markingAtt, setMarkingAtt] = useState(false);
  const [deletingPayoutId, setDeletingPayoutId] = useState<number | null>(null);

  const loadProfile = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await api.get(`/employees/${empId}?month=${encodeURIComponent(month)}&allMonths=${showAllMonths}`);
      setProfile(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load employee profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [empId, month, showAllMonths]);

  const handleMarkAttendance = async (dateStr: string, status: string | null) => {
    try {
      setMarkingAtt(true);
      await api.post(`/employees/${empId}/attendance`, {
        date: dateStr,
        status,
        note: attNote.trim() || undefined
      });
      setSelectedDay(null);
      setAttNote('');
      await loadProfile();
      onDataChanged();
    } catch (err: any) {
      alert(err.message || 'Failed to update attendance');
    } finally {
      setMarkingAtt(false);
    }
  };

  const handleDeletePayout = async (payoutId: number) => {
    if (!confirm('Delete this payout / cash entry permanently?')) return;
    try {
      setDeletingPayoutId(payoutId);
      await api.delete(`/employees/payouts/${payoutId}`);
      await loadProfile();
      onDataChanged();
    } catch (err: any) {
      alert(err.message || 'Failed to delete entry');
    } finally {
      setDeletingPayoutId(null);
    }
  };

  // Build calendar days for the selected YYYY-MM
  const [yearStr, monStr] = month.split('-');
  const yr = parseInt(yearStr, 10) || new Date().getFullYear();
  const mo = parseInt(monStr, 10) || (new Date().getMonth() + 1);
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const attMap = new Map<string, AttendanceRecord>();
  (profile?.attendances || []).forEach((a) => attMap.set(a.date, a));

  const calendarDays = Array.from({ length: daysInMonth }, (_, idx) => {
    const dayNum = idx + 1;
    const dateStr = `${yearStr}-${monStr}-${String(dayNum).padStart(2, '0')}`;
    const weekday = new Date(yr, mo - 1, dayNum).toLocaleDateString('en-IN', { weekday: 'short' });
    return { dayNum, dateStr, weekday, record: attMap.get(dateStr) };
  });

  const filteredPayouts = (profile?.payouts || []).filter((p) =>
    typeFilter === 'all' ? true : p.type === typeFilter
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/80 shrink-0">
          {profile ? (
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black text-sm">
                {profile.employee.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-black text-slate-900 font-display">
                    {profile.employee.name}
                  </h2>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">
                    {profile.employee.empCode}
                  </span>
                  {!profile.employee.isActive && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-700">
                      Inactive
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-0.5">
                  <span className="flex items-center gap-1">
                    <Briefcase className="w-3 h-3" /> {profile.employee.roleTitle}
                  </span>
                  <span className="flex items-center gap-1 font-mono">
                    <Phone className="w-3 h-3" /> {profile.employee.phoneNumber}
                  </span>
                  <span className="flex items-center gap-1 font-mono">
                    <Calendar className="w-3 h-3" /> Joined {new Date(profile.employee.joiningDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-sm font-bold text-slate-700">Employee Profile</div>
          )}

          <div className="flex items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-slate-800"
            />
            {profile && (
              <button
                type="button"
                onClick={() => onEditEmployee(profile.employee)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-7 h-7 animate-spin" />
              <p className="text-xs font-medium">Loading employee profile, attendance, and payouts...</p>
            </div>
          ) : error || !profile ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error || 'Unable to load profile'}</span>
            </div>
          ) : (
            <>
              {/* 1. Salary & Expense Reconciliation for Selected Month */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono">
                  Salary &amp; Expense Summary — {month}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Base Salary</p>
                    <p className="text-base font-black font-mono text-slate-900 mt-1">
                      ₹{profile.monthSummary.monthlySalary.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200">
                    <p className="text-[10px] font-bold uppercase text-indigo-700">Leave Deduct</p>
                    <p className="text-base font-black font-mono text-indigo-800 mt-1">
                      ₹{(profile.monthSummary.leaveDeduction || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[9px] font-mono text-indigo-600">
                      {profile.monthSummary.totalAbsenceDays || 0}/{profile.monthSummary.monthlyLeaveAllocated ?? 2}d used
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                    <p className="text-[10px] font-bold uppercase text-amber-700">Mid-Month Need</p>
                    <p className="text-base font-black font-mono text-amber-800 mt-1">
                      ₹{profile.monthSummary.advanceTaken.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-yellow-50/70 border border-yellow-300">
                    <p className="text-[10px] font-bold uppercase text-yellow-800">Cash Taken</p>
                    <p className="text-base font-black font-mono text-yellow-900 mt-1">
                      ₹{profile.monthSummary.drawerCashTaken.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                    <p className="text-[10px] font-bold uppercase text-emerald-700">Salary Paid</p>
                    <p className="text-base font-black font-mono text-emerald-800 mt-1">
                      ₹{profile.monthSummary.salaryPaid.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className={`p-3 rounded-xl border ${profile.monthSummary.overdrawnAmount > 0 ? 'bg-rose-100/80 border-rose-300' : 'bg-blue-50/70 border-blue-200'}`}>
                    <p className="text-[10px] font-bold uppercase text-slate-600">
                      {profile.monthSummary.overdrawnAmount > 0 ? 'Overdrawn' : 'Remaining'}
                    </p>
                    <p className={`text-base font-black font-mono mt-1 ${profile.monthSummary.overdrawnAmount > 0 ? 'text-rose-800' : 'text-blue-800'}`}>
                      ₹{(profile.monthSummary.overdrawnAmount > 0
                        ? profile.monthSummary.overdrawnAmount
                        : profile.monthSummary.remainingPayable
                      ).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900 text-white">
                    <p className="text-[10px] font-bold uppercase text-slate-300">Total Spent</p>
                    <p className="text-base font-black font-mono mt-1">
                      ₹{profile.monthSummary.totalSpent.toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>
              </div>

              {/* 2. Monthly Attendance Calendar */}
              <div className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-mono">
                      Attendance Sheet, {new Date(yr, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: '2-digit' })}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-semibold">
                      <span className="text-emerald-700">Present: {profile.monthSummary.attendanceStats.present}</span>
                      <span className="text-amber-700">Half Day: {profile.monthSummary.attendanceStats.halfDay}</span>
                      <span className="text-rose-700">Absent: {profile.monthSummary.attendanceStats.absent}</span>
                      <span className="text-blue-700">Leave: {profile.monthSummary.attendanceStats.leave}</span>
                      <span className="text-slate-600 font-mono">
                        (Allocated: {profile.monthSummary.monthlyLeaveAllocated ?? 2}d • Extra Chargeable: {profile.monthSummary.chargeableAbsentDays ?? 0}d)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">P = Present (Default)</span>
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">½ = Half</span>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">A = Absent</span>
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">L = Leave</span>
                  </div>
                </div>

                <div className="grid grid-cols-7 sm:grid-cols-10 md:grid-cols-11 gap-1.5">
                  {calendarDays.map((d) => {
                    const meta = d.record ? ATT_STATUS_META[d.record.status] : null;
                    const isSelected = selectedDay === d.dateStr;
                    return (
                      <button
                        key={d.dateStr}
                        type="button"
                        onClick={() => {
                          setSelectedDay(isSelected ? null : d.dateStr);
                          setAttNote(d.record?.note || '');
                        }}
                        title={d.record ? `${d.dateStr}: ${meta?.label}${d.record.note ? ` (${d.record.note})` : ''}` : `${d.dateStr}: Present (Default)`}
                        className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                          isSelected ? 'ring-2 ring-slate-900' : ''
                        } ${meta ? meta.cellClass : 'bg-emerald-50/40 border-emerald-200/70 text-emerald-800 hover:border-slate-400'}`}
                      >
                        <div className="text-[9px] font-mono opacity-75">{d.weekday}</div>
                        <div className="text-xs font-black leading-tight">{d.dayNum}</div>
                        <div className="text-[10px] font-black font-mono mt-0.5">
                          {meta ? meta.short : 'P'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedDay && (
                  <div className="p-3 rounded-xl bg-white border border-slate-300 shadow-xs space-y-2.5 animate-in fade-in">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 font-mono">
                        Mark Attendance for {selectedDay}
                      </span>
                      <input
                        type="text"
                        value={attNote}
                        onChange={(e) => setAttNote(e.target.value)}
                        placeholder="Optional note (e.g. came late / sick leave)"
                        className="flex-1 min-w-[200px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={markingAtt}
                        onClick={() => handleMarkAttendance(selectedDay, 'present')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Present
                      </button>
                      <button
                        type="button"
                        disabled={markingAtt}
                        onClick={() => handleMarkAttendance(selectedDay, 'half_day')}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" /> Half Day
                      </button>
                      <button
                        type="button"
                        disabled={markingAtt}
                        onClick={() => handleMarkAttendance(selectedDay, 'absent')}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Absent
                      </button>
                      {((profile.monthSummary.freeLeavesRemaining ?? 0) > 0 || attMap.get(selectedDay)?.status === 'leave') && (
                        <button
                          type="button"
                          disabled={markingAtt}
                          onClick={() => handleMarkAttendance(selectedDay, 'leave')}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Coffee className="w-3.5 h-3.5" /> Leave
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={markingAtt}
                        onClick={() => handleMarkAttendance(selectedDay, null)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer ml-auto"
                      >
                        Reset to Present
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Month-by-Month Totals + Complete Payout / Drawer Cash History */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Month-wise Summary Table */}
                <div className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 font-mono">
                      Month-Wise Expense Totals
                    </h4>
                    <span className="text-[10px] font-mono text-slate-400">
                      All-Time: ₹{profile.lifetimeTotals.totalExpense.toLocaleString('en-IN')}
                    </span>
                  </div>
                  {profile.monthWiseBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">No salary or cash entries yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {profile.monthWiseBreakdown.map((m) => (
                        <button
                          key={m.month}
                          type="button"
                          onClick={() => { setMonth(m.month); setShowAllMonths(false); }}
                          className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                            m.month === month && !showAllMonths
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold font-mono">
                            <span className="flex items-center gap-1.5">
                              <span>{m.month}</span>
                              {m.salary > 0 && (
                                <span className={`text-[9px] px-1.5 py-0.5 rounded font-sans font-bold ${
                                  m.month === month && !showAllMonths
                                    ? 'bg-emerald-500 text-white'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}>
                                  ✓ Sal Paid
                                </span>
                              )}
                            </span>
                            <span>₹{m.total.toLocaleString('en-IN')}</span>
                          </div>
                          <div className={`text-[10px] mt-0.5 font-mono ${m.month === month && !showAllMonths ? 'text-slate-300' : 'text-slate-500'}`}>
                            Sal: ₹{m.salary} • Adv: ₹{m.advance} • Drawer: ₹{m.drawerCash}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Detailed Transactions Table */}
                <div className="lg:col-span-2 border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { key: 'all', label: 'All Entries' },
                        { key: 'salary', label: 'Salary Days' },
                        { key: 'advance', label: 'Mid-Month Need' },
                        { key: 'drawer_cash', label: 'Drawer Cash Days' }
                      ].map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setTypeFilter(tab.key as any)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            typeFilter === tab.key
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAllMonths((v) => !v)}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      {showAllMonths ? `Showing All Months (${month} only)` : 'Show All Months'}
                    </button>
                  </div>

                  {filteredPayouts.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      No matching entries for {showAllMonths ? 'all months' : month}.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {filteredPayouts.map((p) => {
                        const meta = TYPE_META[p.type] || TYPE_META.drawer_cash;
                        return (
                          <div
                            key={p.id}
                            className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-3 bg-slate-50/40"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.badgeClass}`}>
                                  {meta.label}
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-700">
                                  {new Date(p.payoutDate).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric'
                                  })}
                                </span>
                                <span className="text-[10px] font-mono text-slate-400">
                                  [{p.salaryMonth}] • {p.paymentMethod} • by {p.recordedBy}
                                </span>
                              </div>
                              {p.note && (
                                <p className="text-xs text-slate-600 mt-1 truncate">{p.note}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-sm font-black font-mono text-slate-900">
                                ₹{p.amount.toLocaleString('en-IN')}
                              </span>
                              <button
                                type="button"
                                disabled={deletingPayoutId === p.id}
                                onClick={() => handleDeletePayout(p.id)}
                                title="Delete entry"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
