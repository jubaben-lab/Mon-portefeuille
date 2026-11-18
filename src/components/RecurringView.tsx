import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Pause, Pencil, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import type { Category, RecurringRule, TransactionType } from '../types.ts';
import { formatEUR } from '../utils/format.ts';
import { CategoryIcon } from '../utils/icons.tsx';

interface RecurringViewProps {
  monthKey: string;
  categories: Category[];
  rules: RecurringRule[];
  onCreateRule: (payload: {
    type: TransactionType;
    label: string;
    amount: number;
    category_id: string;
    day_of_month: number;
    start_month: string;
  }) => Promise<void>;
  onUpdateRule: (
    id: string,
    payload: Partial<{
      type: TransactionType;
      label: string;
      amount: number;
      category_id: string;
      day_of_month: number;
      start_month: string;
      is_active: boolean;
    }>
  ) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onSyncMonth: () => Promise<number>;
}

export function RecurringView({
  monthKey,
  categories,
  rules,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onSyncMonth,
}: RecurringViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const [type, setType] = useState<TransactionType>('expense');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dayOfMonth, setDayOfMonth] = useState('5');
  const [startMonth, setStartMonth] = useState(monthKey);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');

  const filteredCats = useMemo(
    () => categories.filter((c) => c.type === type),
    [categories, type]
  );

  useEffect(() => {
    if (!modalOpen) return;
    if (!filteredCats.some((c) => c.id === categoryId)) {
      setCategoryId(filteredCats[0]?.id || '');
    }
  }, [type, filteredCats, categoryId, modalOpen]);

  const monthlyRecurringTotals = useMemo(() => {
    const active = rules.filter((r) => r.is_active);
    const income = active
      .filter((r) => r.type === 'income')
      .reduce((acc, r) => acc + r.amount, 0);
    const expense = active
      .filter((r) => r.type === 'expense')
      .reduce((acc, r) => acc + r.amount, 0);
    return { activeCount: active.length, income, expense };
  }, [rules]);

  function openNewModal() {
    setEditingRule(null);
    setType('expense');
    setLabel('');
    setAmount('');
    setDayOfMonth('5');
    setStartMonth(monthKey);
    const firstExp = categories.find((c) => c.type === 'expense');
    setCategoryId(firstExp?.id || categories[0]?.id || '');
    setError('');
    setModalOpen(true);
  }

  function openEditModal(rule: RecurringRule) {
    setEditingRule(rule);
    setType(rule.type);
    setLabel(rule.label);
    setAmount(String(rule.amount));
    setCategoryId(rule.category_id);
    setDayOfMonth(String(rule.day_of_month));
    setStartMonth(rule.start_month);
    setError('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(amount.replace(',', '.'));
    const numericDay = Math.min(28, Math.max(1, Math.round(Number(dayOfMonth) || 1)));
    if (!label.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0 || !categoryId) {
      setError('Veuillez remplir un libellé, une catégorie et un montant positif.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      if (editingRule) {
        await onUpdateRule(editingRule.id, {
          type,
          label: label.trim(),
          amount: Math.round(numericAmount * 100) / 100,
          category_id: categoryId,
          day_of_month: numericDay,
          start_month: startMonth,
        });
      } else {
        await onCreateRule({
          type,
          label: label.trim(),
          amount: Math.round(numericAmount * 100) / 100,
          category_id: categoryId,
          day_of_month: numericDay,
          start_month: startMonth,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setError((err as Error).message || 'Erreur lors de la sauvegarde.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSync() {
    setSyncing(true);
    try {
      await onSyncMonth();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Transactions récurrentes mensuelles
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Générées automatiquement chaque mois sans doublon (salaire, loyer, abonnements).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={syncing}
            onClick={handleSync}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Synchroniser ce mois
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle récurrence
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">Règles actives</span>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {monthlyRecurringTotals.activeCount} / {rules.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">Recettes fixes mensuelles</span>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#16A34A]">
            +{formatEUR(monthlyRecurringTotals.income)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">Charges fixes mensuelles</span>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            -{formatEUR(monthlyRecurringTotals.expense)}
          </p>
        </div>
      </div>

      {/* Rules List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {rules.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <CalendarClock className="w-7 h-7 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-900">
              Aucune transaction récurrente configurée
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Automatisez vos revenus réguliers et charges fixes pour pré-remplir chaque nouveau mois.
            </p>
            <button
              type="button"
              onClick={openNewModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Créer une règle récurrente
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rules.map((rule) => {
              const cat = categories.find((c) => c.id === rule.category_id);
              return (
                <div
                  key={rule.id}
                  className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                    rule.is_active ? 'hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                      {cat && (
                        <CategoryIcon
                          iconKey={cat.icon}
                          className="w-4 h-4"
                          style={{ color: cat.color }}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{rule.label}</p>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span>{cat?.name || 'Catégorie'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Le {rule.day_of_month} de chaque mois
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Depuis {rule.start_month}</span>
                        <span aria-hidden="true">·</span>
                        <span className={rule.is_active ? 'text-[#16A34A] font-medium' : 'text-slate-500'}>
                          {rule.is_active ? 'Active' : 'En pause'}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                    <span
                      className={`text-sm font-mono tabular-nums font-semibold ${
                        rule.type === 'income' ? 'text-[#16A34A]' : 'text-slate-900'
                      }`}
                    >
                      {rule.type === 'income' ? '+' : '-'}
                      {formatEUR(rule.amount)}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdateRule(rule.id, { is_active: !rule.is_active })}
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                        aria-label={rule.is_active ? 'Mettre en pause' : 'Activer'}
                        title={rule.is_active ? 'Mettre en pause' : 'Activer'}
                      >
                        {rule.is_active ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(rule)}
                        className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                        aria-label={`Modifier ${rule.label}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRule(rule.id)}
                        className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-md transition-colors"
                        aria-label={`Supprimer ${rule.label}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingRule ? 'Modifier la récurrence' : 'Nouvelle règle récurrente'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  className={`py-2 text-xs font-medium rounded-md transition-colors ${
                    type === 'expense' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Dépense fixe
                </button>
                <button
                  type="button"
                  onClick={() => setType('income')}
                  className={`py-2 text-xs font-medium rounded-md transition-colors ${
                    type === 'income' ? 'bg-white text-[#16A34A] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Recette fixe
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Libellé</label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ex : Loyer appartement"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Montant (€)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0,00"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Jour du mois (1–28)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={dayOfMonth}
                    onChange={(e) => setDayOfMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Catégorie</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    required
                  >
                    {filteredCats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Mois de début
                  </label>
                  <input
                    type="month"
                    value={startMonth}
                    onChange={(e) => setStartMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    required
                  />
                </div>
              </div>

              {error && (
                <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {saving ? 'Enregistrement...' : editingRule ? 'Mettre à jour' : 'Créer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
