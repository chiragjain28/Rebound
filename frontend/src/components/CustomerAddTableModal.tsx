'use client';

import React, { useState, useRef } from 'react';
import { api } from '../lib/api';
import { Table } from '../types';
import { X, Gamepad2, Users, Play, AlertCircle, Loader2 } from 'lucide-react';

interface CustomerAddTableModalProps {
  customer: {
    id: number;
    name: string;
    phone?: string;
  };
  tables: Table[];
  onClose: () => void;
  onSuccess: () => void;
}

export const CustomerAddTableModal: React.FC<CustomerAddTableModalProps> = ({
  customer,
  tables,
  onClose,
  onSuccess
}) => {
  const [ps4PlayerCount, setPs4PlayerCount] = useState<number>(1);
  const [assigningTableId, setAssigningTableId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);

  const availableTables = tables.filter((t) => t.status !== 'occupied');

  const handleAssign = async (table: Table) => {
    if (submittingRef.current || assigningTableId !== null) return;
    submittingRef.current = true;
    try {
      setError('');
      setAssigningTableId(table.id);
      await api.post(`/tables/${table.id}/assign`, {
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone || undefined,
        playerCount: table.gameType === 'PS4' ? ps4PlayerCount : 1
      });
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to assign table');
      setAssigningTableId(null);
      submittingRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-100 bg-slate-50/70">
          <div>
            <h2 className="text-sm font-bold text-slate-900 font-display flex items-center gap-2">
              <Gamepad2 className="w-4 h-4 text-blue-600" />
              <span>Add Table to Visit</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customer: <strong className="text-slate-800">{customer.name}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Optional PS4 player count picker if an available PS4 exists */}
          {availableTables.some((t) => t.gameType === 'PS4') && (
            <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-indigo-950 uppercase tracking-wider">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-indigo-600" />
                  <span>PS4 Players (if selecting PS4)</span>
                </span>
                <span className="font-mono text-indigo-700">
                  ₹{ps4PlayerCount === 1 ? 80 : ps4PlayerCount === 2 ? 150 : 200}/hr
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { count: 1, label: '1P (₹80)' },
                  { count: 2, label: '2P (₹150)' },
                  { count: 3, label: '3P (₹200)' },
                  { count: 4, label: '4P (₹200)' }
                ].map((p) => (
                  <button
                    key={p.count}
                    type="button"
                    onClick={() => setPs4PlayerCount(p.count)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                      ps4PlayerCount === p.count
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {availableTables.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
              All tables are currently occupied.
            </div>
          ) : (
            <div className="space-y-2">
              {availableTables.map((t) => {
                const isPS4 = t.gameType === 'PS4';
                const displayName = t.name || (isPS4 ? `Station ${t.number}` : `${t.gameType} Table ${t.number}`);
                const rate = isPS4
                  ? (ps4PlayerCount === 1 ? 80 : ps4PlayerCount === 2 ? 150 : 200)
                  : (t.ratePerHour || (t.gameType === 'MidSnooker' ? 220 : 160));
                const isBusy = assigningTableId === t.id;

                return (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs shrink-0">
                        {isPS4 ? <Gamepad2 className="w-4 h-4" /> : `#${t.number}`}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{displayName}</p>
                        <p className="text-[10px] text-slate-500 font-mono">
                          {isPS4 ? `PlayStation 4 (${ps4PlayerCount}P)` : t.gameType} • ₹{rate}/hr
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={assigningTableId !== null}
                      onClick={() => handleAssign(t)}
                      className="px-3 py-1.5 bg-slate-900 hover:bg-blue-600 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Starting...</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-white" />
                          <span>Start</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
