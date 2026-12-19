'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Plus,
  Trash2,
  X
} from 'lucide-react';

export interface CigaretteBrandOption {
  menuItemId: number;
  name: string;
  sticksPerPacket?: number;
}

interface BillLineDraft {
  menuItemId: string;
  packets: string;
  lineAmount: string;
}

interface Props {
  brands: CigaretteBrandOption[];
  todayIst: string;
  selectedMonth?: string;
  mode: 'modal' | 'card';
  onCancel?: () => void;
  onSaved?: (summary: { totalBoxes: number; totalAmount: number }) => void;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxWidth = 1200;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function BuyCigaretteBillForm({
  brands,
  todayIst,
  selectedMonth,
  mode,
  onCancel,
  onSaved
}: Props) {
  const defaultBrandId = brands[0]?.menuItemId ? String(brands[0].menuItemId) : '';
  const [purchaseDate, setPurchaseDate] = useState(todayIst);
  const [paymentMethod, setPaymentMethod] = useState('Drawer Cash');
  const [note, setNote] = useState('');
  const [billPhoto, setBillPhoto] = useState<string | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [lines, setLines] = useState<BillLineDraft[]>([
    { menuItemId: defaultBrandId, packets: '', lineAmount: '' }
  ]);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [submittingBill, setSubmittingBill] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (brands.length > 0 && lines.length === 1 && !lines[0].menuItemId) {
      setLines([{ menuItemId: String(brands[0].menuItemId), packets: '', lineAmount: '' }]);
    }
  }, [brands]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    setCompressingPhoto(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setBillPhoto(compressed);
    } catch (err: any) {
      setFormError(err.message || 'Could not process image');
    } finally {
      setCompressingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddLine = () => {
    setLines((prev) => [...prev, { menuItemId: defaultBrandId, packets: '', lineAmount: '' }]);
  };

  const handleRemoveLine = (idx: number) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleLineChange = (idx: number, field: keyof BillLineDraft, val: string) => {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)));
  };

  const autoLineSum =
    Math.round(
      lines.reduce((sum, l) => sum + Math.max(0, parseFloat(l.lineAmount || '0') || 0), 0) * 100
    ) / 100;
  const totalBoxesInForm = lines.reduce(
    (sum, l) => sum + Math.max(0, parseInt(l.packets || '0', 10) || 0),
    0
  );

  const handleSubmitBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingBill) return;
    setFormError('');
    setFormSuccess('');

    const validItems = lines
      .map((l) => ({
        menuItemId: parseInt(l.menuItemId, 10),
        packetsAdded: Math.max(0, parseInt(l.packets || '0', 10) || 0),
        looseAdded: 0,
        lineAmount: Math.max(0, parseFloat(l.lineAmount || '0') || 0)
      }))
      .filter((i) => !isNaN(i.menuItemId) && i.menuItemId > 0 && i.packetsAdded > 0);

    if (validItems.length === 0) {
      setFormError('Please enter boxes for at least one cigarette brand.');
      return;
    }

    const calculatedTotal =
      Math.round(validItems.reduce((sum, i) => sum + i.lineAmount, 0) * 100) / 100;
    if (calculatedTotal <= 0) {
      setFormError('Please enter the amount (₹) for the boxes bought.');
      return;
    }

    const totalBoxes = validItems.reduce((sum, i) => sum + i.packetsAdded, 0);

    setSubmittingBill(true);
    try {
      await api.post('/cigarettes/purchases', {
        purchaseDate,
        monthKey: purchaseDate ? purchaseDate.slice(0, 7) : selectedMonth,
        totalAmount: calculatedTotal,
        paymentMethod,
        billPhoto,
        note: note.trim() || undefined,
        items: validItems
      });

      if (mode === 'card') {
        setNote('');
        setBillPhoto(null);
        setLines([{ menuItemId: defaultBrandId, packets: '', lineAmount: '' }]);
        setFormSuccess(
          `Saved purchase bill: ${totalBoxes} ${totalBoxes === 1 ? 'box' : 'boxes'} (₹${calculatedTotal.toLocaleString('en-IN')})`
        );
        setTimeout(() => setFormSuccess(''), 4000);
      }

      onSaved?.({ totalBoxes, totalAmount: calculatedTotal });
    } catch (err: any) {
      setFormError(err.message || 'Failed to save purchase bill');
    } finally {
      setSubmittingBill(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-slate-50">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Buy Cigarettes (Stock + Bill)</h3>
          <p className="text-xs text-slate-500">Adds boxes to stock and logs expense automatically.</p>
        </div>
        {mode === 'modal' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <form
        onSubmit={handleSubmitBill}
        className={`p-5 space-y-3.5 ${mode === 'modal' ? 'max-h-[80vh] overflow-y-auto' : ''}`}
      >
        {formError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {formSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{formSuccess}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Bill Date</label>
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Paid From</label>
            <div className="relative">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full appearance-none pl-3 pr-8 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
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

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-600">Cigarettes in This Bill</label>
            <button
              type="button"
              onClick={handleAddLine}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Brand
            </button>
          </div>

          <div className={`space-y-2 ${mode === 'modal' ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-6 relative">
                  <select
                    value={line.menuItemId}
                    onChange={(e) => handleLineChange(idx, 'menuItemId', e.target.value)}
                    className="w-full appearance-none pl-2.5 pr-7 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 cursor-pointer"
                  >
                    <option value="">Select Brand</option>
                    {brands.map((s) => (
                      <option key={s.menuItemId} value={s.menuItemId}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                </div>
                <div className="col-span-2">
                  <input
                    type="number"
                    min="0"
                    value={line.packets}
                    onChange={(e) => handleLineChange(idx, 'packets', e.target.value)}
                    placeholder="Boxes"
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900 text-center"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={line.lineAmount}
                    onChange={(e) => handleLineChange(idx, 'lineAmount', e.target.value)}
                    placeholder="₹ Amt"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-900"
                  />
                </div>
                <div className="col-span-1 flex justify-center">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveLine(idx)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-xs font-semibold text-slate-600">
              Total Bill ({totalBoxesInForm} {totalBoxesInForm === 1 ? 'box' : 'boxes'})
            </span>
            <span className="text-base font-black text-slate-900">
              ₹{autoLineSum.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Note (optional)</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Dealer / bill no."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800"
          />
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          {billPhoto ? (
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={billPhoto}
                  alt="Uploaded bill"
                  className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-800">Bill Photo Attached</p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Change Photo
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBillPhoto(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={compressingPhoto}
              className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              {compressingPhoto ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
              <span>{compressingPhoto ? 'Preparing Photo...' : 'Upload Bill Photo'}</span>
            </button>
          )}
        </div>

        <div className="flex gap-2 pt-1">
          {mode === 'modal' && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submittingBill}
            className="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {submittingBill ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{submittingBill ? 'Saving...' : 'Save Purchase Bill'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
