import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileUp, Upload, X } from 'lucide-react';
import type { Category, PaymentMethod } from '../types.ts';
import { formatDateShort, formatEUR } from '../utils/format.ts';
import {
  downloadCsvTemplate,
  parseCategoriesInput,
  parsePaymentMethodsInput,
  parseTransactionsInput,
  type ParsedCategoryImport,
  type ParsedPaymentMethodImport,
  type ParsedTransactionImport,
} from '../utils/importParser.ts';
import { PaymentMethodIcon } from '../utils/icons.tsx';

export type ImportKind = 'transactions' | 'categories' | 'payment_methods';

interface ImportModalProps {
  isOpen: boolean;
  initialKind: ImportKind;
  existingCategories: Category[];
  existingPaymentMethods: PaymentMethod[];
  onClose: () => void;
  onImportCategories: (items: ParsedCategoryImport[]) => Promise<void>;
  onImportPaymentMethods: (items: ParsedPaymentMethodImport[]) => Promise<void>;
  onImportTransactions: (items: ParsedTransactionImport[]) => Promise<void>;
}

export function ImportModal({
  isOpen,
  initialKind,
  existingCategories,
  existingPaymentMethods,
  onClose,
  onImportCategories,
  onImportPaymentMethods,
  onImportTransactions,
}: ImportModalProps) {
  const [kind, setKind] = useState<ImportKind>(initialKind);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedCategories = useMemo(
    () => (kind === 'categories' ? parseCategoriesInput(rawText) : { items: [], warnings: [] }),
    [kind, rawText]
  );

  const parsedPaymentMethods = useMemo(
    () =>
      kind === 'payment_methods' ? parsePaymentMethodsInput(rawText) : { items: [], warnings: [] },
    [kind, rawText]
  );

  const parsedTransactions = useMemo(
    () => (kind === 'transactions' ? parseTransactionsInput(rawText) : { items: [], warnings: [] }),
    [kind, rawText]
  );

  const missingCategoryNames = useMemo(() => {
    if (kind !== 'transactions') return [];
    const existingSet = new Set(
      existingCategories.map((c) => `${c.name.trim().toLowerCase()}::${c.type}`)
    );
    const missing = new Set<string>();
    for (const tx of parsedTransactions.items) {
      const key = `${tx.category_name.trim().toLowerCase()}::${tx.type}`;
      if (!existingSet.has(key)) {
        missing.add(tx.category_name.trim());
      }
    }
    return Array.from(missing);
  }, [kind, parsedTransactions.items, existingCategories]);

  const missingPaymentMethodNames = useMemo(() => {
    if (kind !== 'transactions') return [];
    const existingSet = new Set(existingPaymentMethods.map((pm) => pm.name.trim().toLowerCase()));
    const missing = new Set<string>();
    for (const tx of parsedTransactions.items) {
      if (!tx.payment_method) continue;
      const clean = tx.payment_method.trim();
      if (!existingSet.has(clean.toLowerCase())) {
        missing.add(clean);
      }
    }
    return Array.from(missing);
  }, [kind, parsedTransactions.items, existingPaymentMethods]);

  if (!isOpen) return null;

  function handleKindChange(nextKind: ImportKind) {
    setKind(nextKind);
    setRawText('');
    setFileName('');
    setSubmitError('');
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setSubmitError('');
    const reader = new FileReader();
    reader.onload = () => {
      setRawText(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      setSubmitError('Impossible de lire le fichier sélectionné.');
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleConfirmImport() {
    setSubmitError('');
    setSubmitting(true);
    try {
      if (kind === 'categories') {
        if (parsedCategories.items.length === 0) return;
        await onImportCategories(parsedCategories.items);
      } else if (kind === 'payment_methods') {
        if (parsedPaymentMethods.items.length === 0) return;
        await onImportPaymentMethods(parsedPaymentMethods.items);
      } else {
        if (parsedTransactions.items.length === 0) return;
        await onImportTransactions(parsedTransactions.items);
      }
      setRawText('');
      setFileName('');
      onClose();
    } catch (err) {
      setSubmitError((err as Error).message || "Erreur lors de l'import.");
    } finally {
      setSubmitting(false);
    }
  }

  const activeItemsCount =
    kind === 'categories'
      ? parsedCategories.items.length
      : kind === 'payment_methods'
      ? parsedPaymentMethods.items.length
      : parsedTransactions.items.length;
  const activeWarnings =
    kind === 'categories'
      ? parsedCategories.warnings
      : kind === 'payment_methods'
      ? parsedPaymentMethods.warnings
      : parsedTransactions.warnings;

  const unitLabel =
    kind === 'categories'
      ? 'catégorie(s)'
      : kind === 'payment_methods'
      ? 'moyen(s) de paiement'
      : 'opération(s)';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div>
            <h2 id="import-modal-title" className="text-lg font-semibold text-slate-900">
              Importer des données (CSV ou JSON)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compatible avec les exports Excel français (;), virgules décimales et dates JJ/MM/AAAA.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* Kind Switch + Template Download */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
              <button
                type="button"
                onClick={() => handleKindChange('transactions')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  kind === 'transactions'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Transactions
              </button>
              <button
                type="button"
                onClick={() => handleKindChange('categories')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  kind === 'categories'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Catégories
              </button>
              <button
                type="button"
                onClick={() => handleKindChange('payment_methods')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  kind === 'payment_methods'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Paiements
              </button>
            </div>

            <button
              type="button"
              onClick={() => downloadCsvTemplate(kind)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Télécharger un modèle CSV
            </button>
          </div>

          {/* File Drop / Picker */}
          <div className="border border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <FileUp className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {fileName ? fileName : 'Sélectionner un fichier CSV ou JSON'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {kind === 'transactions'
                    ? 'Colonnes attendues : date, libelle, montant, type (depense/recette), categorie, moyen_de_paiement'
                    : kind === 'categories'
                    ? 'Colonnes attendues : nom, type (depense/recette), budget, couleur'
                    : 'Colonne attendue : nom (ou une ligne par moyen de paiement)'}
                </p>
              </div>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Choisir un fichier
              </button>
            </div>
          </div>

          {/* Direct Paste Area */}
          <div>
            <label
              htmlFor="import-raw-textarea"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Ou collez directement vos lignes CSV / JSON
            </label>
            <textarea
              id="import-raw-textarea"
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder={
                kind === 'transactions'
                  ? 'date;libelle;montant;type;categorie;moyen_de_paiement\n14/11/2026;Courses supermarché;54,20;depense;Alimentation;Carte bancaire'
                  : kind === 'categories'
                  ? 'nom;type;budget\nVoyages;depense;200\nDividendes;recette;150'
                  : 'nom\nCarte bancaire\nVirement bancaire\nPrélèvement automatique\nEspèces'
              }
              className="w-full px-3.5 py-2.5 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
            />
          </div>

          {/* Warnings */}
          {activeWarnings.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-950 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
                Points d&apos;attention ({activeWarnings.length})
              </p>
              <ul className="list-disc list-inside space-y-0.5 text-amber-900">
                {activeWarnings.slice(0, 4).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
                {activeWarnings.length > 4 && (
                  <li>… et {activeWarnings.length - 4} autre(s) avertissement(s)</li>
                )}
              </ul>
            </div>
          )}

          {/* Missing categories or payment methods notice for transactions */}
          {kind === 'transactions' &&
            (missingCategoryNames.length > 0 || missingPaymentMethodNames.length > 0) && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700 space-y-1.5">
                {missingCategoryNames.length > 0 && (
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                    <span>
                      Catégories nouvelles qui seront créées automatiquement :{' '}
                      <strong className="text-slate-900">{missingCategoryNames.join(', ')}</strong>.
                    </span>
                  </div>
                )}
                {missingPaymentMethodNames.length > 0 && (
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                    <span>
                      Moyens de paiement nouveaux qui seront ajoutés à votre liste :{' '}
                      <strong className="text-slate-900">
                        {missingPaymentMethodNames.join(', ')}
                      </strong>
                      .
                    </span>
                  </div>
                )}
              </div>
            )}

          {/* Preview Table */}
          {activeItemsCount > 0 && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900">
                  Aperçu ({activeItemsCount} {unitLabel} prête(s) à importer)
                </span>
                {activeItemsCount > 6 && (
                  <span className="text-slate-500">6 premières lignes affichées</span>
                )}
              </div>

              {kind === 'categories' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th className="py-2 px-4 font-medium">Nom</th>
                        <th className="py-2 px-4 font-medium">Type</th>
                        <th className="py-2 px-4 font-medium text-right">Enveloppe par défaut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedCategories.items.slice(0, 6).map((cat, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-4 font-medium text-slate-900">{cat.name}</td>
                          <td className="py-2 px-4 text-slate-600">
                            {cat.type === 'income' ? 'Recette' : 'Dépense'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900">
                            {formatEUR(cat.default_budget)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : kind === 'payment_methods' ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th className="py-2 px-4 font-medium">Moyen de paiement</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedPaymentMethods.items.slice(0, 6).map((pm, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-4 font-medium text-slate-900">
                            <span className="inline-flex items-center gap-2">
                              <PaymentMethodIcon name={pm.name} className="w-3.5 h-3.5 shrink-0" />
                              <span>{pm.name}</span>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500">
                        <th className="py-2 px-4 font-medium">Date</th>
                        <th className="py-2 px-4 font-medium">Libellé</th>
                        <th className="py-2 px-4 font-medium">Catégorie</th>
                        <th className="py-2 px-4 font-medium">Moyen de paiement</th>
                        <th className="py-2 px-4 font-medium text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedTransactions.items.slice(0, 6).map((tx, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {formatDateShort(tx.occurred_on)}
                          </td>
                          <td className="py-2 px-4 font-medium text-slate-900">{tx.label}</td>
                          <td className="py-2 px-4 text-slate-600">{tx.category_name}</td>
                          <td className="py-2 px-4 text-slate-600">
                            {tx.payment_method ? (
                              <span className="inline-flex items-center gap-1.5">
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
                            className={`py-2 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                              tx.type === 'income' ? 'text-[#16A34A]' : 'text-slate-900'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'}
                            {formatEUR(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {submitError && (
            <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {submitError}
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0 bg-white">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={submitting || activeItemsCount === 0}
            onClick={handleConfirmImport}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {submitting
              ? 'Importation en cours...'
              : `Importer ${activeItemsCount} ${unitLabel}`}
          </button>
        </div>
      </div>
    </div>
  );
}
