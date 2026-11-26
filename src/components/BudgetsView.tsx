import React, { useMemo, useState } from 'react';
import { Check, Pencil, SlidersHorizontal } from 'lucide-react';
import type { Category, MonthlyBudget, Transaction, TransactionType } from '../types.ts';
import { formatEUR } from '../utils/format.ts';
import { CategoryIcon } from '../utils/icons.tsx';

interface BudgetsViewProps {
  monthKey: string;
  categories: Category[];
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  onSaveBudget: (categoryId: string, limitAmount: number) => Promise<void>;
  onNavigateToCategoriesSettings: () => void;
  onNavigateToCategoryTransactions: (categoryId: string) => void;
}

export function BudgetsView({
  categories,
  budgets,
  transactions,
  onSaveBudget,
  onNavigateToCategoriesSettings,
  onNavigateToCategoryTransactions,
}: BudgetsViewProps) {
  const [activeType, setActiveType] = useState<TransactionType>('expense');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [draftLimit, setDraftLimit] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const rows = useMemo(() => {
    const actualCentsMap = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === activeType) {
        actualCentsMap.set(
          tx.category_id,
          (actualCentsMap.get(tx.category_id) || 0) + Math.round(tx.amount * 100)
        );
      }
    }

    return categories
      .filter((c) => c.type === activeType)
      .map((category) => {
        const budget = budgets.find((b) => b.category_id === category.id);
        const limit = budget?.limit_amount ?? category.default_budget ?? 0;
        const actual = (actualCentsMap.get(category.id) || 0) / 100;
        const diff =
          activeType === 'expense'
            ? Math.round((limit - actual) * 100) / 100
            : Math.round((actual - limit) * 100) / 100;
        const ratio = limit > 0 ? (actual / limit) * 100 : 0;
        return { category, limit, actual, diff, ratio };
      })
      .sort((a, b) => b.ratio - a.ratio);
  }, [categories, budgets, transactions, activeType]);

  const summary = useMemo(() => {
    const totalAllocatedCents = rows.reduce((acc, r) => acc + Math.round(r.limit * 100), 0);
    const totalActualCents = rows.reduce((acc, r) => acc + Math.round(r.actual * 100), 0);
    const totalAllocated = totalAllocatedCents / 100;
    const totalActual = totalActualCents / 100;
    const warningCount = rows.filter((r) => r.limit > 0 && r.ratio >= 80 && r.ratio < 100).length;
    const overCount = rows.filter((r) => r.limit > 0 && r.ratio >= 100).length;
    const achievementPct = totalAllocated > 0 ? (totalActual / totalAllocated) * 100 : 0;
    return {
      totalAllocated,
      totalActual,
      totalRemaining: (totalAllocatedCents - totalActualCents) / 100,
      totalIncomeVariance: (totalActualCents - totalAllocatedCents) / 100,
      warningCount,
      overCount,
      achievementPct,
    };
  }, [rows]);

  function startEdit(catId: string, currentLimit: number) {
    setEditingCatId(catId);
    setDraftLimit(String(currentLimit));
  }

  async function commitEdit(catId: string) {
    const parsed = Math.max(0, Number(draftLimit.replace(',', '.')) || 0);
    setSavingId(catId);
    try {
      await onSaveBudget(catId, Math.round(parsed * 100) / 100);
      setEditingCatId(null);
    } finally {
      setSavingId(null);
    }
  }

  const isExpense = activeType === 'expense';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Budgets mensuels par catégorie</h2>
          <p className="text-xs text-slate-500 mt-1">
            {isExpense
              ? 'Définissez vos plafonds par enveloppe de dépense. Les alertes se déclenchent à 80 % et 100 %.'
              : 'Définissez vos objectifs mensuels par enveloppe de recette et suivez leur réalisation.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setActiveType('expense');
                setEditingCatId(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                isExpense
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dépenses
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveType('income');
                setEditingCatId(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !isExpense
                  ? 'bg-white text-[#16A34A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Recettes
            </button>
          </div>

          <button
            type="button"
            onClick={onNavigateToCategoriesSettings}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Gérer les catégories dans Paramètres
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">
            {isExpense ? 'Enveloppe totale' : 'Enveloppe attendue'}
          </span>
          <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {formatEUR(summary.totalAllocated)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">
            {isExpense ? 'Consommé' : 'Encaissé'}
          </span>
          <p
            className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
              isExpense ? 'text-slate-900' : 'text-[#16A34A]'
            }`}
          >
            {formatEUR(summary.totalActual)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">
            {isExpense ? 'Reste disponible' : 'Écart vs objectif'}
          </span>
          <p
            className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
              isExpense
                ? summary.totalRemaining < 0
                  ? 'text-[#DC2626]'
                  : 'text-[#16A34A]'
                : summary.totalIncomeVariance >= 0
                ? 'text-[#16A34A]'
                : 'text-slate-700'
            }`}
          >
            {isExpense
              ? formatEUR(summary.totalRemaining)
              : `${summary.totalIncomeVariance > 0 ? '+' : ''}${formatEUR(summary.totalIncomeVariance)}`}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500">
            {isExpense ? 'État des seuils' : 'Réalisation'}
          </span>
          <p className="mt-1 text-sm font-medium text-slate-900">
            {isExpense ? (
              summary.overCount > 0 ? (
                <span className="text-[#DC2626]">
                  {summary.overCount} dépassé(s) · {summary.warningCount} vigilance
                </span>
              ) : summary.warningCount > 0 ? (
                <span className="text-[#D97706]">{summary.warningCount} en vigilance (≥ 80 %)</span>
              ) : (
                <span className="text-[#16A34A]">Tous les budgets maîtrisés</span>
              )
            ) : summary.totalAllocated > 0 ? (
              <span
                className={`font-mono tabular-nums ${
                  summary.achievementPct >= 100 ? 'text-[#16A34A]' : 'text-slate-900'
                }`}
              >
                {Math.round(summary.achievementPct)} % de l&apos;objectif mensuel
              </span>
            ) : (
              <span className="text-slate-500">Aucun objectif défini</span>
            )}
          </p>
        </div>
      </div>

      {/* Category Budget Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {isExpense
                ? "Aucune catégorie de dépense n'est encore définie."
                : "Aucune catégorie de recette n'est encore définie."}
            </p>
            <button
              type="button"
              onClick={onNavigateToCategoriesSettings}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              Créer une catégorie dans Paramètres
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {rows.map(({ category, limit, actual, diff, ratio }) => {
              const isEditing = editingCatId === category.id;
              const isOver = isExpense && limit > 0 && ratio >= 100;
              const isWarn = isExpense && limit > 0 && ratio >= 80 && ratio < 100;
              const isGoalReached = !isExpense && limit > 0 && ratio >= 100;

              const statusLabel = isExpense
                ? limit <= 0
                  ? 'Sans plafond'
                  : isOver
                  ? 'Dépassement'
                  : isWarn
                  ? 'Vigilance 80 %'
                  : 'Maîtrisé'
                : limit <= 0
                ? 'Sans objectif'
                : isGoalReached
                ? 'Objectif atteint'
                : 'En cours';

              const statusColorClass = isExpense
                ? limit <= 0
                  ? 'text-slate-500'
                  : isOver
                  ? 'text-[#DC2626]'
                  : isWarn
                  ? 'text-[#D97706]'
                  : 'text-[#16A34A]'
                : limit <= 0
                ? 'text-slate-500'
                : isGoalReached
                ? 'text-[#16A34A]'
                : 'text-slate-700';

              return (
                <div key={category.id} className="p-5 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                        <CategoryIcon
                          iconKey={category.icon}
                          className="w-4 h-4"
                          style={{ color: category.color }}
                        />
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onNavigateToCategoryTransactions(category.id)}
                          className="text-sm font-semibold text-slate-900 hover:underline text-left truncate block"
                        >
                          {category.name}
                        </button>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                          <span className={`font-medium ${statusColorClass}`}>{statusLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {limit > 0
                              ? isExpense
                                ? `${Math.round(ratio)} % utilisé`
                                : `${Math.round(ratio)} % réalisé`
                              : isExpense
                              ? 'Aucun seuil'
                              : 'Aucune enveloppe'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 md:justify-end">
                      <div className="text-left md:text-right">
                        <span className="block text-[11px] text-slate-500">
                          {isExpense ? 'Dépensé' : 'Encaissé'}
                        </span>
                        <span
                          className={`text-sm font-mono tabular-nums font-medium ${
                            isExpense ? 'text-slate-900' : 'text-[#16A34A]'
                          }`}
                        >
                          {formatEUR(actual)}
                        </span>
                      </div>

                      <div className="text-left md:text-right">
                        <span className="block text-[11px] text-slate-500">
                          {isExpense ? 'Reste' : 'Écart'}
                        </span>
                        <span
                          className={`text-sm font-mono tabular-nums font-medium ${
                            isExpense
                              ? limit > 0 && diff < 0
                                ? 'text-[#DC2626]'
                                : 'text-slate-700'
                              : limit > 0 && diff >= 0
                              ? 'text-[#16A34A]'
                              : 'text-slate-700'
                          }`}
                        >
                          {limit > 0
                            ? isExpense
                              ? formatEUR(diff)
                              : `${diff > 0 ? '+' : ''}${formatEUR(diff)}`
                            : '—'}
                        </span>
                      </div>

                      <div className="text-left md:text-right min-w-[160px]">
                        <span className="block text-[11px] text-slate-500">Enveloppe du mois</span>
                        {isEditing ? (
                          <div className="mt-1 flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={draftLimit}
                              onChange={(e) => setDraftLimit(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitEdit(category.id);
                                if (e.key === 'Escape') setEditingCatId(null);
                              }}
                              className="w-24 px-2.5 py-1 text-sm font-mono tabular-nums border border-slate-900 rounded-md focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={savingId === category.id}
                              onClick={() => commitEdit(category.id)}
                              className="p-1.5 bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors"
                              aria-label="Valider l'enveloppe"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="mt-0.5 flex items-center md:justify-end gap-2">
                            <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                              {formatEUR(limit)}
                            </span>
                            <button
                              type="button"
                              onClick={() => startEdit(category.id, limit)}
                              className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              aria-label={`Modifier l'enveloppe de ${category.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {limit > 0 && (
                    <div className="mt-3.5 relative h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      {isExpense && (
                        <div
                          className="absolute top-0 bottom-0 w-[1px] bg-slate-300 z-10"
                          style={{ left: '80%' }}
                          title="Seuil de vigilance 80 %"
                        />
                      )}
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          isExpense
                            ? isOver
                              ? 'bg-[#DC2626]'
                              : isWarn
                              ? 'bg-[#D97706]'
                              : 'bg-[#16A34A]'
                            : isGoalReached
                            ? 'bg-[#16A34A]'
                            : 'bg-slate-900'
                        }`}
                        style={{ width: `${Math.min(100, Math.round(ratio))}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
