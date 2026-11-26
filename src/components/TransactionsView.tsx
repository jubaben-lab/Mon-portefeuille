import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import type { Category, PaymentMethod, Transaction } from '../types.ts';
import { formatDateShort, formatEUR } from '../utils/format.ts';
import { CategoryIcon, PaymentMethodIcon } from '../utils/icons.tsx';

interface TransactionsViewProps {
  categories: Category[];
  paymentMethods: PaymentMethod[];
  transactions: Transaction[];
  initialCategoryFilter?: string;
  onOpenNew: () => void;
  onOpenImport: () => void;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: string) => Promise<void>;
}

export function TransactionsView({
  categories,
  paymentMethods,
  transactions,
  initialCategoryFilter = 'all',
  onOpenNew,
  onOpenImport,
  onEdit,
  onDelete,
}: TransactionsViewProps) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter);
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmingTx, setConfirmingTx] = useState<Transaction | null>(null);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    setCategoryFilter(initialCategoryFilter);
  }, [initialCategoryFilter]);

  useEffect(() => {
    if (!confirmingTx) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deletingId) {
        setConfirmingTx(null);
        setDeleteError('');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmingTx, deletingId]);

  const paymentMethodOptions = useMemo(() => {
    const names = new Set<string>(paymentMethods.map((pm) => pm.name));
    transactions.forEach((tx) => {
      if (tx.payment_method) names.add(tx.payment_method);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [paymentMethods, transactions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && tx.category_id !== categoryFilter) return false;
      if (paymentMethodFilter !== 'all') {
        if (paymentMethodFilter === '__none__') {
          if (tx.payment_method) return false;
        } else if (tx.payment_method !== paymentMethodFilter) {
          return false;
        }
      }
      if (q) {
        const catName = categories.find((c) => c.id === tx.category_id)?.name.toLowerCase() || '';
        const match =
          tx.label.toLowerCase().includes(q) ||
          (tx.payment_method || '').toLowerCase().includes(q) ||
          catName.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, categoryFilter, paymentMethodFilter, search, categories]);

  const filteredSummary = useMemo(() => {
    const incomeCents = filtered
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + Math.round(t.amount * 100), 0);
    const expenseCents = filtered
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.round(t.amount * 100), 0);
    return {
      income: incomeCents / 100,
      expense: expenseCents / 100,
    };
  }, [filtered]);

  function openDeleteConfirmation(tx: Transaction) {
    setDeleteError('');
    setConfirmingTx(tx);
  }

  function closeDeleteConfirmation() {
    if (deletingId) return;
    setConfirmingTx(null);
    setDeleteError('');
  }

  async function handleConfirmDelete() {
    if (!confirmingTx) return;
    const targetId = confirmingTx.id;
    setDeletingId(targetId);
    setDeleteError('');
    try {
      await onDelete(targetId);
      setConfirmingTx(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Impossible de supprimer l'opération."
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Journal des opérations</h2>
          <p className="text-xs text-slate-500 mt-1">
            {filtered.length} opération{filtered.length > 1 ? 's' : ''} affichée{filtered.length > 1 ? 's' : ''}
            {' · '}
            Recettes : <span className="font-mono tabular-nums text-[#16A34A]">{formatEUR(filteredSummary.income)}</span>
            {' · '}
            Dépenses : <span className="font-mono tabular-nums text-slate-900">{formatEUR(filteredSummary.expense)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Importer
          </button>
          <button
            type="button"
            onClick={onOpenNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouvelle opération
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un libellé, un moyen de paiement ou une catégorie..."
            className="w-full pl-9 pr-9 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Effacer la recherche"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'expense', 'income'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'all' ? 'Toutes' : t === 'expense' ? 'Dépenses' : 'Recettes'}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filtrer par catégorie"
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
          >
            <option value="all">Toutes les catégories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type === 'income' ? 'Recette' : 'Dépense'})
              </option>
            ))}
          </select>

          <select
            value={paymentMethodFilter}
            onChange={(e) => setPaymentMethodFilter(e.target.value)}
            aria-label="Filtrer par moyen de paiement"
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
          >
            <option value="all">Tous les moyens de paiement</option>
            <option value="__none__">Non précisé</option>
            {paymentMethodOptions.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-medium text-slate-900">Aucune opération correspondante</p>
            <p className="text-xs text-slate-500">
              Ajustez vos filtres ou ajoutez une première recette ou dépense pour ce mois.
            </p>
            <button
              type="button"
              onClick={onOpenNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une opération
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-4">Libellé</th>
                  <th className="py-3 px-4">Catégorie</th>
                  <th className="py-3 px-4">Moyen de paiement</th>
                  <th className="py-3 px-4 text-right">Montant</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((tx) => {
                  const cat = categories.find((c) => c.id === tx.category_id);
                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-slate-50/80 transition-colors h-[44px]"
                    >
                      <td className="py-2.5 px-5 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatDateShort(tx.occurred_on)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{tx.label}</div>
                        {tx.recurring_rule_id && (
                          <div className="text-xs text-slate-500">Récurrente</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2 text-xs text-slate-700">
                          {cat && (
                            <CategoryIcon
                              iconKey={cat.icon}
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: cat.color }}
                            />
                          )}
                          <span>{cat?.name || 'Catégorie'}</span>
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {tx.payment_method ? (
                          <span className="inline-flex items-center gap-2">
                            <PaymentMethodIcon
                              name={tx.payment_method}
                              className="w-3.5 h-3.5 shrink-0"
                            />
                            <span>{tx.payment_method}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          tx.type === 'income' ? 'text-[#16A34A]' : 'text-slate-900'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatEUR(tx.amount)}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEdit(tx)}
                            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            aria-label={`Modifier ${tx.label}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === tx.id}
                            onClick={() => openDeleteConfirmation(tx)}
                            className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-md transition-colors disabled:opacity-40"
                            aria-label={`Supprimer ${tx.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmingTx && (() => {
        const confirmingCat = categories.find((c) => c.id === confirmingTx.category_id);
        const isDeleting = deletingId === confirmingTx.id;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-tx-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                closeDeleteConfirmation();
              }
            }}
          >
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0" />
                  <h3 id="delete-tx-title" className="text-base font-semibold text-slate-900">
                    Supprimer l&apos;opération
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={closeDeleteConfirmation}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-40"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
                <p>Voulez-vous vraiment supprimer cette opération du journal ?</p>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 break-words">
                        {confirmingTx.label}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {formatDateShort(confirmingTx.occurred_on)}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-mono tabular-nums font-semibold shrink-0 ${
                        confirmingTx.type === 'income' ? 'text-[#16A34A]' : 'text-slate-900'
                      }`}
                    >
                      {confirmingTx.type === 'income' ? '+' : '-'}
                      {formatEUR(confirmingTx.amount)}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      {confirmingCat && (
                        <CategoryIcon
                          iconKey={confirmingCat.icon}
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: confirmingCat.color }}
                        />
                      )}
                      <span>{confirmingCat?.name || 'Catégorie'}</span>
                    </span>
                    {confirmingTx.payment_method && (
                      <span className="inline-flex items-center gap-1.5">
                        <PaymentMethodIcon
                          name={confirmingTx.payment_method}
                          className="w-3.5 h-3.5 shrink-0"
                        />
                        <span>{confirmingTx.payment_method}</span>
                      </span>
                    )}
                  </div>
                </div>

                <p>Cette action est définitive et recalculera les totaux du mois.</p>

                {deleteError && (
                  <div className="p-3 text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg">
                    {deleteError}
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-white">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={closeDeleteConfirmation}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {isDeleting ? 'Suppression...' : 'Confirmer la suppression'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
