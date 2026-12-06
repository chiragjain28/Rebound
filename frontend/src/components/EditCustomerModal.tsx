'use client';

import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import {
  AlertTriangle,
  Lock,
  Trash2,
  User,
  X,
} from 'lucide-react';

export interface EditableCustomerTarget {
  id: string | number;
  name: string;
  firstName?: string;
  lastName?: string;
  phone: string;
}

interface DeletionEligibility {
  canDelete: boolean;
  hasActiveSession?: boolean;
  hasUnpaidCredit?: boolean;
  currentCreditDue?: number;
}

interface EditCustomerModalProps {
  customer: EditableCustomerTarget;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}

export const EditCustomerModal: React.FC<EditCustomerModalProps> = ({
  customer,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const [firstName, setFirstName] = useState(customer.firstName || customer.name || '');
  const [lastName, setLastName] = useState(customer.lastName || '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDeleteTooltip, setShowDeleteTooltip] = useState(false);
  const [eligibility, setEligibility] = useState<DeletionEligibility | null>(null);
  const [loadingEligibility, setLoadingEligibility] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFirstName(customer.firstName || customer.name || '');
    setLastName(customer.lastName || '');
    setShowDeleteConfirm(false);
    setError(null);

    let active = true;
    setLoadingEligibility(true);
    api
      .get(`/customers/${encodeURIComponent(customer.phone)}/eligibility`)
      .then((res) => {
        if (active) setEligibility(res);
      })
      .catch(() => {
        if (active) setEligibility(null);
      })
      .finally(() => {
        if (active) setLoadingEligibility(false);
      });

    return () => {
      active = false;
    };
  }, [customer]);

  const clearCustomerCache = () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('rebound_customer_profiles_cache');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim()) {
      setError('First name is required.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await api.put(`/customers/${encodeURIComponent(customer.phone)}`, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      clearCustomerCache();
      onSaved();
    } catch (err: any) {
      setError(err.message || 'Failed to update customer details.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      setDeleting(true);
      setError(null);
      await api.delete(`/customers/${encodeURIComponent(customer.phone)}`);
      clearCustomerCache();
      onDeleted();
    } catch (err: any) {
      setError(err.message || 'Failed to delete customer.');
    } finally {
      setDeleting(false);
    }
  };

  const isWalkIn = Boolean(
    customer.phone && (customer.phone.startsWith('WALK-') || customer.phone.replace(/\D/g, '').length < 10)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono block">
              Customer Profile
            </span>
            <h2 className="text-base font-bold text-slate-900 font-display flex items-center gap-2 mt-0.5">
              <User className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">{customer.name}</span>
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="relative"
              onMouseEnter={() => setShowDeleteTooltip(true)}
              onMouseLeave={() => setShowDeleteTooltip(false)}
            >
              <button
                type="button"
                disabled={loadingEligibility || !eligibility?.canDelete}
                onClick={() => eligibility?.canDelete && setShowDeleteConfirm(true)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                  eligibility?.canDelete
                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer shadow-2xs'
                    : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed opacity-70'
                }`}
              >
                {eligibility?.canDelete ? (
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span>Delete Customer</span>
              </button>

              {showDeleteTooltip && eligibility && !eligibility.canDelete && (
                <div className="absolute right-0 top-full mt-2 w-72 z-50 pointer-events-none bg-white border border-amber-300 rounded-xl p-3 text-amber-900 text-xs space-y-1.5 shadow-xl">
                  <div className="flex items-center gap-2 font-bold text-amber-800">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>Deletion Protected</span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Customer cannot be deleted while they have an active session or unpaid outstanding balance.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
              {error}
            </div>
          )}

          {showDeleteConfirm && eligibility?.canDelete && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-rose-800 space-y-3">
              <p className="text-xs font-semibold">
                Are you sure you want to permanently delete <b>{customer.name}</b>?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-3 py-1.5 bg-white text-slate-700 border border-slate-200 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={deleting}
                  className="px-4 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer"
                >
                  {deleting ? 'Deleting...' : 'Yes, Delete'}
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  First Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-slate-900 placeholder-slate-400 focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Surname / Last Name
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-xl bg-white border border-slate-200 px-3.5 py-2 text-slate-900 placeholder-slate-400 focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 text-xs font-semibold"
                />
              </div>
            </div>

            <div>
              <label className="flex justify-between items-center text-xs font-bold text-slate-700 mb-1">
                <span>Mobile Number</span>
                <span className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                  <Lock className="h-3 w-3" /> Immutable Key
                </span>
              </label>
              <input
                type="text"
                disabled
                value={isWalkIn ? 'Walk-in (No Phone)' : customer.phone}
                className="w-full rounded-xl bg-slate-100 border border-slate-200 px-3.5 py-2 text-slate-500 font-mono text-xs cursor-not-allowed"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold rounded-xl cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-xs disabled:opacity-50 transition-all cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
