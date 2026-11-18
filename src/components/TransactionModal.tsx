import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Upload, X } from 'lucide-react';
import type {
  Category,
  MonthlyBudget,
  PaymentMethod,
  Transaction,
  TransactionType,
} from '../types.ts';
import { formatEUR, getTodayInMonth } from '../utils/format.ts';
import { PaymentMethodIcon } from '../utils/icons.tsx';

interface TransactionModalProps {
  isOpen: boolean;
  monthKey: string;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  editingTransaction: Transaction | null;
  onClose: () => void;
  onCreatePaymentMethod: (name: string) => Promise<PaymentMethod>;
  onOpenImportPaymentMethods?: () => void;
  onSave: (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    occurred_on: string;
    label: string;
    payment_method: string;
    category_id: string;
  }) => Promise<void>;
}

export function TransactionModal({
  isOpen,
  monthKey,
  categories,
  paymentMethods,
  budgets,
  transactions,
  editingTransaction,
  onClose,
  onCreatePaymentMethod,
  onOpenImportPaymentMethods,
  onSave,
}: TransactionModalProps) {
  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [occurredOn, setOccurredOn] = useState(getTodayInMonth(monthKey));
  const [paymentMethod, setPaymentMethod] = useState('');
  const [quickAddingPm, setQuickAddingPm] = useState(false);
  const [newPmName, setNewPmName] = useState('');
  const [quickPmSaving, setQuickPmSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const filteredCategories = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setQuickAddingPm(false);
    setNewPmName('');
    if (editingTransaction) {
      setType(editingTransaction.type);
      setAmount(String(editingTransaction.amount));
      setLabel(editingTransaction.label);
      setCategoryId(editingTransaction.category_id);
      setOccurredOn(editingTransaction.occurred_on);
      setPaymentMethod(editingTransaction.payment_method || '');
    } else {
      setType('expense');
      setAmount('');
      setLabel('');
      setOccurredOn(getTodayInMonth(monthKey));
      setPaymentMethod('');
      const firstExp = categories.find((c) => c.type === 'expense');
      setCategoryId(firstExp ? firstExp.id : categories[0]?.id || '');
    }
  }, [isOpen, editingTransaction, monthKey, categories]);

  useEffect(() => {
    if (!isOpen) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCategories[0]?.id || '');
    }
  }, [type, filteredCategories, categoryId, isOpen]);

  const budgetProjection = useMemo(() => {
    if (type !== 'expense' || !categoryId) return null;
    const budget = budgets.find((b) => b.category_id === categoryId);
    const limit = budget?.limit_amount ?? 0;
    if (limit <= 0) return null;

    const currentSpent = transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.category_id === categoryId &&
          t.id !== editingTransaction?.id
      )
      .reduce((acc, t) => acc + t.amount, 0);

    const parsedAmount = Math.max(0, Number(amount.replace(',', '.')) || 0);
    const projectedSpent = currentSpent + parsedAmount;
    const ratio = (projectedSpent / limit) * 100;

    return {
      limit,
      currentSpent,
      projectedSpent,
      ratio,
    };
  }, [type, categoryId, budgets, transactions, editingTransaction, amount]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount.replace(',', '.'));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Veuillez saisir un montant valide supérieur à 0.');
      return;
    }
    if (!label.trim()) {
      setError('Veuillez indiquer un libellé pour cette opération.');
      return;
    }
    if (!categoryId) {
      setError('Veuillez sélectionner une catégorie.');
      return;
    }
    if (!occurredOn) {
      setError('Veuillez sélectionner une date.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await onSave({
        id: editingTransaction?.id,
        type,
        amount: Math.round(numericAmount * 100) / 100,
        occurred_on: occurredOn,
        label: label.trim(),
        payment_method: paymentMethod.trim(),
        category_id: categoryId,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message || "Impossible d'enregistrer l'opération.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickAddPaymentMethod() {
    const clean = newPmName.trim();
    if (!clean) return;
    setQuickPmSaving(true);
    setError('');
    try {
      const created = await onCreatePaymentMethod(clean);
      setPaymentMethod(created.name);
      setNewPmName('');
      setQuickAddingPm(false);
    } catch (err) {
      setError((err as Error).message || "Impossible d'ajouter le moyen de paiement.");
    } finally {
      setQuickPmSaving(false);
    }
  }

  const hasUnlistedCurrentMethod =
    Boolean(paymentMethod) &&
    !paymentMethods.some((pm) => pm.name.toLowerCase() === paymentMethod.toLowerCase());

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="tx-modal-title" className="text-lg font-semibold text-slate-900">
            {editingTransaction ? "Modifier l'opération" : 'Nouvelle opération'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Fermer la fenêtre"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div>
            <span className="block text-xs font-medium text-slate-500 mb-2">
              Type d&apos;opération
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  type === 'expense'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Dépense
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  type === 'income'
                    ? 'bg-white text-[#16A34A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Recette
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-amount" className="block text-xs font-medium text-slate-600 mb-1.5">
                Montant (€)
              </label>
              <input
                id="tx-amount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="0,00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                required
              />
            </div>

            <div>
              <label htmlFor="tx-date" className="block text-xs font-medium text-slate-600 mb-1.5">
                Date
              </label>
              <input
                id="tx-date"
                type="date"
                value={occurredOn}
                onChange={(e) => setOccurredOn(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="tx-label" className="block text-xs font-medium text-slate-600 mb-1.5">
              Libellé
            </label>
            <input
              id="tx-label"
              type="text"
              placeholder={type === 'expense' ? 'Ex : Courses supermarché' : 'Ex : Salaire mensuel'}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              required
            />
          </div>

          <div>
            <label htmlFor="tx-category" className="block text-xs font-medium text-slate-600 mb-1.5">
              Catégorie
            </label>
            <select
              id="tx-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              required
            >
              {filteredCategories.length === 0 ? (
                <option value="">Aucune catégorie disponible</option>
              ) : (
                filteredCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {budgetProjection && (
            <div
              className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                budgetProjection.ratio >= 100
                  ? 'bg-red-50/70 border-red-200 text-red-900'
                  : budgetProjection.ratio >= 80
                  ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <div className="flex items-center justify-between font-medium">
                <span className="flex items-center gap-1.5">
                  {budgetProjection.ratio >= 80 && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                  {budgetProjection.ratio >= 100
                    ? 'Alerte : dépassement du budget mensuel'
                    : budgetProjection.ratio >= 80
                    ? 'Vigilance : seuil des 80 % franchi'
                    : 'Impact sur le budget du mois'}
                </span>
                <span className="font-mono tabular-nums">
                  {Math.round(budgetProjection.ratio)} %
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600 font-mono tabular-nums">
                <span>Après opération : {formatEUR(budgetProjection.projectedSpent)}</span>
                <span>Plafond : {formatEUR(budgetProjection.limit)}</span>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="tx-payment-method" className="block text-xs font-medium text-slate-600">
                Moyen de paiement
              </label>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setQuickAddingPm((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  Nouveau
                </button>
                {onOpenImportPaymentMethods && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenImportPaymentMethods();
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors"
                  >
                    <Upload className="w-3 h-3" />
                    Importer
                  </button>
                )}
              </div>
            </div>

            <div className="relative flex items-center">
              <span className="absolute left-3 pointer-events-none flex items-center">
                <PaymentMethodIcon name={paymentMethod} className="w-4 h-4" />
              </span>
              <select
                id="tx-payment-method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              >
                <option value="">Non précisé</option>
                {paymentMethods.map((pm) => (
                  <option key={pm.id} value={pm.name}>
                    {pm.name}
                  </option>
                ))}
                {hasUnlistedCurrentMethod && (
                  <option value={paymentMethod}>{paymentMethod}</option>
                )}
              </select>
            </div>

            {quickAddingPm && (
              <div className="mt-2 flex items-center gap-2">
                <div className="relative flex-1 flex items-center">
                  <span className="absolute left-2.5 pointer-events-none flex items-center">
                    <PaymentMethodIcon name={newPmName} className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={newPmName}
                    onChange={(e) => setNewPmName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickAddPaymentMethod();
                      }
                    }}
                    placeholder="Ex : Carte Ticket Restaurant"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-slate-900"
                  />
                </div>
                <button
                  type="button"
                  disabled={quickPmSaving || !newPmName.trim()}
                  onClick={handleQuickAddPaymentMethod}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
                >
                  {quickPmSaving ? 'Ajout...' : 'Ajouter'}
                </button>
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting || filteredCategories.length === 0}
              className="px-5 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {submitting
                ? 'Enregistrement...'
                : editingTransaction
                ? 'Mettre à jour'
                : 'Enregistrer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
