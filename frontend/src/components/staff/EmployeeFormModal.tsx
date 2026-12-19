'use client';

import React, { useState, useRef } from 'react';
import { api } from '../../lib/api';
import { X, Loader2, UserPlus, Save, AlertCircle } from 'lucide-react';

export interface EditableEmployee {
  id: number;
  empCode: string;
  name: string;
  phoneNumber: string;
  roleTitle: string;
  monthlySalary: number;
  monthlyLeaveAllocated?: number;
  joiningDate: string;
  notes?: string | null;
  isActive: boolean;
}

interface EmployeeFormModalProps {
  employee?: EditableEmployee | null;
  onClose: () => void;
  onSuccess: () => void;
}

function toIstDateInput(val?: string | Date): string {
  const d = val ? new Date(val) : new Date();
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(d);
}

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  employee,
  onClose,
  onSuccess
}) => {
  const isEdit = Boolean(employee);
  const [empCode, setEmpCode] = useState(employee?.empCode || '');
  const [name, setName] = useState(employee?.name || '');
  const [phoneNumber, setPhoneNumber] = useState(employee?.phoneNumber || '');
  const [roleTitle, setRoleTitle] = useState(employee?.roleTitle || 'Staff');
  const [monthlySalary, setMonthlySalary] = useState(
    employee ? String(employee.monthlySalary) : ''
  );
  const [monthlyLeaveAllocated, setMonthlyLeaveAllocated] = useState(
    employee?.monthlyLeaveAllocated !== undefined ? String(employee.monthlyLeaveAllocated) : '2'
  );
  const [joiningDate, setJoiningDate] = useState(toIstDateInput(employee?.joiningDate));
  const [notes, setNotes] = useState(employee?.notes || '');
  const [isActive, setIsActive] = useState(employee ? employee.isActive : true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;

    if (!name.trim()) {
      setError('Employee name is required.');
      return;
    }
    if (!phoneNumber.trim()) {
      setError('Phone number is required.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError('');

    try {
      const payload = {
        ...(empCode.trim() ? { empCode: empCode.trim().toUpperCase() } : {}),
        name: name.trim(),
        phoneNumber: phoneNumber.trim(),
        roleTitle: roleTitle.trim() || 'Staff',
        monthlySalary: monthlySalary ? parseFloat(monthlySalary) : 0,
        monthlyLeaveAllocated: monthlyLeaveAllocated !== '' ? parseFloat(monthlyLeaveAllocated) : 2,
        joiningDate: joiningDate || undefined,
        notes: notes.trim() || null,
        ...(isEdit ? { isActive } : {})
      };

      if (isEdit && employee) {
        await api.patch(`/employees/${employee.id}`, payload);
      } else {
        await api.post('/employees', payload);
      }
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to save employee');
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 font-display">
                {isEdit ? `Edit ${employee?.name}` : 'Add New Employee'}
              </h3>
              <p className="text-xs text-slate-500">
                {isEdit ? `Emp ID: ${employee?.empCode}` : 'Create employee profile & monthly base salary'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-3.5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Emp ID
              </label>
              <input
                type="text"
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                placeholder="Auto (EMP-001)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Full Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Suresh Verma"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Phone Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="10-digit mobile"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Role / Position
              </label>
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="e.g. Table Marker / Cafe"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Monthly Salary (₹)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={monthlySalary}
                onChange={(e) => setMonthlySalary(e.target.value)}
                placeholder="e.g. 12000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Leaves / Month
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={monthlyLeaveAllocated}
                onChange={(e) => setMonthlyLeaveAllocated(e.target.value)}
                placeholder="2"
                title="Paid leaves allocated per month before salary deduction"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
                Joining Date
              </label>
              <input
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-mono font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-400 -mt-1.5">
            Absences beyond allocated monthly leaves are deducted pro-rata from monthly salary.
          </p>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 font-mono">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Shift timings, ID proof note, etc."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:border-slate-500 focus:outline-none"
            />
          </div>

          {isEdit && (
            <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
              <span className="text-xs font-semibold text-slate-700">Employee Currently Active</span>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 accent-slate-900 cursor-pointer"
              />
            </label>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isEdit ? 'Save Changes' : 'Create Employee'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
