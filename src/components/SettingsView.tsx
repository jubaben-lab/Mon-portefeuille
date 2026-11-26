import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  CreditCard,
  Database,
  FolderKanban,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { Category, PaymentMethod, StorageStatus, TransactionType } from '../types.ts';
import { formatEUR } from '../utils/format.ts';
import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  CategoryIcon,
  PaymentMethodIcon,
  getPaymentMethodIconMeta,
} from '../utils/icons.tsx';
import {
  type BrowserPermissionState,
  fireTestBrowserNotification,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
} from '../utils/notifications.ts';

export type SettingsTab = 'categories' | 'payment_methods' | 'notifications' | 'supabase';

interface SettingsViewProps {
  initialTab?: SettingsTab;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  storageStatus: StorageStatus;
  sqlSchema: string;
  onCreateCategory: (payload: {
    name: string;
    type: TransactionType;
    color: string;
    icon: string;
    default_budget: number;
  }) => Promise<void>;
  onUpdateCategory: (
    id: string,
    payload: {
      name: string;
      type: TransactionType;
      color: string;
      icon: string;
      default_budget: number;
    }
  ) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onSeedCategories: () => Promise<void>;
  onOpenImportCategories: () => void;
  onCreatePaymentMethod: (name: string) => Promise<void>;
  onUpdatePaymentMethod: (id: string, name: string) => Promise<void>;
  onDeletePaymentMethod: (id: string) => Promise<void>;
  onSeedPaymentMethods: () => Promise<void>;
  onOpenImportPaymentMethods: () => void;
  onRefreshConnection: () => Promise<void>;
}

export function SettingsView({
  initialTab = 'categories',
  categories,
  paymentMethods,
  storageStatus,
  sqlSchema,
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  onSeedCategories,
  onOpenImportCategories,
  onCreatePaymentMethod,
  onUpdatePaymentMethod,
  onDeletePaymentMethod,
  onSeedPaymentMethods,
  onOpenImportPaymentMethods,
  onRefreshConnection,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [catFilter, setCatFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<TransactionType>('expense');
  const [catColor, setCatColor] = useState(CATEGORY_COLORS[0].hex);
  const [catIcon, setCatIcon] = useState(CATEGORY_ICONS[0].key);
  const [catDefaultBudget, setCatDefaultBudget] = useState('250');
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [pmModalOpen, setPmModalOpen] = useState(false);
  const [editingPm, setEditingPm] = useState<PaymentMethod | null>(null);
  const [pmName, setPmName] = useState('');
  const [pmSaving, setPmSaving] = useState(false);
  const [pmError, setPmError] = useState('');
  const [confirmDeletePmId, setConfirmDeletePmId] = useState<string | null>(null);

  const [permission, setPermission] = useState<BrowserPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [notifFeedback, setNotifFeedback] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [checkingConn, setCheckingConn] = useState(false);

  const filteredCategories = useMemo(() => {
    if (catFilter === 'all') return categories;
    return categories.filter((c) => c.type === catFilter);
  }, [categories, catFilter]);

  function openNewCategory() {
    setEditingCat(null);
    setCatName('');
    setCatType('expense');
    setCatColor(CATEGORY_COLORS[0].hex);
    setCatIcon(CATEGORY_ICONS[0].key);
    setCatDefaultBudget('250');
    setCatError('');
    setCatModalOpen(true);
  }

  function openEditCategory(cat: Category) {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatType(cat.type);
    setCatColor(cat.color);
    setCatIcon(cat.icon);
    setCatDefaultBudget(String(cat.default_budget || 0));
    setCatError('');
    setCatModalOpen(true);
  }

  async function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) {
      setCatError('Veuillez saisir un nom de catégorie.');
      return;
    }
    const parsedBudget = Math.max(0, Number(catDefaultBudget.replace(',', '.')) || 0);
    setCatSaving(true);
    setCatError('');
    try {
      const payload = {
        name: catName.trim(),
        type: catType,
        color: catColor,
        icon: catIcon,
        default_budget: Math.round(parsedBudget * 100) / 100,
      };
      if (editingCat) {
        await onUpdateCategory(editingCat.id, payload);
      } else {
        await onCreateCategory(payload);
      }
      setCatModalOpen(false);
    } catch (err) {
      setCatError((err as Error).message || 'Erreur lors de la sauvegarde de la catégorie.');
    } finally {
      setCatSaving(false);
    }
  }

  async function handleEnableNotifications() {
    const res = await requestBrowserNotificationPermission();
    setPermission(res);
    if (res === 'granted') {
      fireTestBrowserNotification();
      setNotifFeedback('Notifications navigateur activées avec succès.');
    } else if (res === 'denied') {
      setNotifFeedback(
        "L'autorisation a été refusée dans le navigateur. Vous pouvez la réactiver dans les paramètres du site."
      );
    } else if (res === 'unsupported') {
      setNotifFeedback("Votre navigateur ou cet aperçu intégré ne prend pas en charge l'API Notification.");
    }
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(sqlSchema);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      setCopiedSql(false);
    }
  }

  async function handleTestConnection() {
    setCheckingConn(true);
    try {
      await onRefreshConnection();
    } finally {
      setCheckingConn(false);
    }
  }

  function openNewPaymentMethod() {
    setEditingPm(null);
    setPmName('');
    setPmError('');
    setPmModalOpen(true);
  }

  function openEditPaymentMethod(pm: PaymentMethod) {
    setEditingPm(pm);
    setPmName(pm.name);
    setPmError('');
    setPmModalOpen(true);
  }

  async function handleSavePaymentMethod(e: React.FormEvent) {
    e.preventDefault();
    if (!pmName.trim()) {
      setPmError('Veuillez saisir un nom pour le moyen de paiement.');
      return;
    }
    setPmSaving(true);
    setPmError('');
    try {
      if (editingPm) {
        await onUpdatePaymentMethod(editingPm.id, pmName.trim());
      } else {
        await onCreatePaymentMethod(pmName.trim());
      }
      setPmModalOpen(false);
    } catch (err) {
      setPmError((err as Error).message || 'Erreur lors de la sauvegarde.');
    } finally {
      setPmSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Paramètres</h2>
        <p className="text-xs text-slate-500 mt-1">
          Gérez vos catégories, moyens de paiement, alertes navigateur et la connexion Supabase.
        </p>
      </div>

      {/* Settings Sub-Menu */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <nav
          aria-label="Menu des paramètres"
          className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-2 space-y-1"
        >
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
              activeTab === 'categories'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <FolderKanban className="w-4 h-4 shrink-0" />
            <span className="truncate">Catégories</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('payment_methods')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
              activeTab === 'payment_methods'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <CreditCard className="w-4 h-4 shrink-0" />
            <span className="truncate">Moyens de paiement</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
              activeTab === 'notifications'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span className="truncate">Notifications</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('supabase')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
              activeTab === 'supabase'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Database className="w-4 h-4 shrink-0" />
            <span className="truncate">Base Supabase</span>
          </button>
        </nav>

        {/* Active Settings Content */}
        <div className="lg:col-span-9">
          {activeTab === 'categories' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Gestion des catégories
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ajoutez, personnalisez ou modifiez vos catégories de dépenses et de recettes.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['all', 'expense', 'income'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setCatFilter(f)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          catFilter === f
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f === 'all' ? 'Toutes' : f === 'expense' ? 'Dépenses' : 'Recettes'}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={onOpenImportCategories}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importer
                  </button>

                  <button
                    type="button"
                    onClick={openNewCategory}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter une catégorie
                  </button>
                </div>
              </div>

              {filteredCategories.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm text-slate-700 font-medium">
                    Aucune catégorie dans cette vue
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={openNewCategory}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      Créer ma première catégorie
                    </button>
                    {categories.length === 0 && storageStatus.mode === 'supabase' && (
                      <button
                        type="button"
                        onClick={onSeedCategories}
                        className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      >
                        Importer les catégories par défaut
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredCategories.map((cat) => (
                    <div
                      key={cat.id}
                      className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                          <CategoryIcon
                            iconKey={cat.icon}
                            className="w-4 h-4"
                            style={{ color: cat.color }}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {cat.name}
                          </p>
                          <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span
                              className={
                                cat.type === 'income'
                                  ? 'text-[#16A34A] font-medium'
                                  : 'text-slate-600'
                              }
                            >
                              {cat.type === 'income' ? 'Recette' : 'Dépense'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              Enveloppe par défaut : {formatEUR(cat.default_budget)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCategory(cat)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Modifier
                        </button>

                        {confirmDeleteId === cat.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteCategory(cat.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#DC2626] hover:bg-red-700 rounded-md transition-colors"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-900"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(cat.id)}
                            className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`Supprimer ${cat.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'payment_methods' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Gestion des moyens de paiement
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Définissez ou importez votre liste de moyens de paiement pour qualifier chaque opération.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenImportPaymentMethods}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importer
                  </button>
                  <button
                    type="button"
                    onClick={openNewPaymentMethod}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un moyen
                  </button>
                </div>
              </div>

              {storageStatus.paymentMethodsTableMissing && (
                <div className="m-6 mb-0 p-4 rounded-lg border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Table Supabase à mettre à jour</p>
                      <p className="text-amber-900 mt-0.5">
                        Exécutez le script SQL mis à jour dans l&apos;onglet Base Supabase pour activer la table{' '}
                        <code className="font-mono bg-white/80 px-1 rounded">payment_methods</code>.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('supabase')}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
                  >
                    Voir le script SQL
                  </button>
                </div>
              )}

              {paymentMethods.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm text-slate-700 font-medium">
                    Aucun moyen de paiement configuré
                  </p>
                  <p className="text-xs text-slate-500">
                    Ajoutez vos cartes et modes de règlement habituels ou importez-les depuis un fichier CSV.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={openNewPaymentMethod}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      Créer un moyen de paiement
                    </button>
                    <button
                      type="button"
                      onClick={onSeedPaymentMethods}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Ajouter les moyens par défaut
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {paymentMethods.map((pm) => (
                    <div
                      key={pm.id}
                      className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                          <PaymentMethodIcon name={pm.name} className="w-4 h-4" />
                        </div>
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {pm.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditPaymentMethod(pm)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Modifier
                        </button>

                        {confirmDeletePmId === pm.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeletePaymentMethod(pm.id);
                                setConfirmDeletePmId(null);
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium text-white bg-[#DC2626] hover:bg-red-700 rounded-md transition-colors"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePmId(null)}
                              className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-900"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePmId(pm.id)}
                            className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`Supprimer ${pm.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Notifications de dépassement (80 % et 100 %)
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Mon portefeuille surveille automatiquement chaque catégorie de dépense dès qu&apos;une opération est ajoutée ou modifiée.
                </p>
              </div>

              <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Seuil de vigilance — 80 %</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Alerte préventive ambre dans l&apos;application et notification navigateur dès 80 % du plafond consommé.
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#D97706] whitespace-nowrap">
                    Actif par défaut
                  </span>
                </div>
                <div className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Seuil de dépassement — 100 %</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Alerte critique carmin dès que le plafond mensuel de la catégorie est atteint ou dépassé.
                    </p>
                  </div>
                  <span className="text-xs font-medium text-[#DC2626] whitespace-nowrap">
                    Actif par défaut
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    Permissions du navigateur
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    État actuel :{' '}
                    <span className="font-medium text-slate-800">
                      {permission === 'granted'
                        ? 'Autorisées'
                        : permission === 'denied'
                        ? 'Bloquées par le navigateur'
                        : permission === 'unsupported'
                        ? 'Non supportées dans ce contexte'
                        : 'Non encore demandées'}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {permission !== 'granted' ? (
                    <button
                      type="button"
                      onClick={handleEnableNotifications}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Activer les notifications navigateur
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        fireTestBrowserNotification();
                        setNotifFeedback('Notification de test envoyée.');
                      }}
                      className="px-4 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Tester une notification
                    </button>
                  )}
                </div>
              </div>

              {notifFeedback && (
                <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  {notifFeedback}
                </p>
              )}
            </div>
          )}

          {activeTab === 'supabase' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Connexion & Authentification Supabase
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Les clés restent strictement côté serveur et chaque utilisateur dispose de ses données isolées par RLS.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={checkingConn}
                  onClick={handleTestConnection}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingConn ? 'animate-spin' : ''}`} />
                  Tester la connexion
                </button>
              </div>

              <div
                className={`p-4 rounded-lg border text-xs space-y-1.5 ${
                  storageStatus.mode === 'supabase'
                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <p className="font-semibold">
                  {storageStatus.mode === 'supabase'
                    ? 'Base & Authentification Supabase opérationnelles'
                    : 'Mode local actif (en attente de configuration Supabase)'}
                </p>
                <p>{storageStatus.supabaseMessage}</p>
              </div>

              <div className="space-y-2 text-xs text-slate-600">
                <p className="font-medium text-slate-900">Étapes pour relier votre projet Supabase :</p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>
                    Ajoutez <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">SUPABASE_URL</code> et{' '}
                    <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">SUPABASE_SERVICE_ROLE_KEY</code> (ou{' '}
                    <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">SUPABASE_ANON_KEY</code>) dans les Secrets de votre environnement.
                  </li>
                  <li>
                    Exécutez le script SQL ci-dessous dans le SQL Editor de votre tableau de bord Supabase pour créer les tables et activer les politiques RLS par <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">user_id</code>.
                  </li>
                  <li>
                    Dans Supabase (<span className="font-medium text-slate-800">Authentication → URL Configuration</span>), configurez l&apos;URL de l&apos;application ci-dessous comme <span className="font-medium text-slate-800">Site URL</span> et ajoutez-la dans <span className="font-medium text-slate-800">Redirect URLs</span> pour que les e-mails de réinitialisation de mot de passe renvoient ici (et non vers <code className="font-mono bg-slate-100 px-1 py-0.5 rounded">localhost:3000</code>).
                  </li>
                  <li>
                    Cliquez sur <strong>Tester la connexion</strong> ci-dessus.
                  </li>
                </ol>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      URL de redirection Auth (Site URL &amp; Redirect URLs)
                    </p>
                    <p className="text-[11px] text-slate-500">
                      À renseigner dans Supabase → Authentication → URL Configuration
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const origin = typeof window !== 'undefined' ? window.location.origin : '';
                      if (origin && navigator.clipboard) {
                        navigator.clipboard.writeText(origin).then(() => {
                          setCopiedUrl(true);
                          setTimeout(() => setCopiedUrl(false), 2000);
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md transition-colors self-start sm:self-auto"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copier l&apos;URL
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono text-xs text-slate-800 bg-white border border-slate-200 rounded px-3 py-2 break-all select-all">
                  {typeof window !== 'undefined' ? window.location.origin : ''}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    Script SQL d&apos;initialisation (PostgreSQL / Supabase)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySql}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                  >
                    {copiedSql ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copier le script SQL
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-[11px] leading-relaxed font-mono bg-slate-950 text-slate-100 rounded-lg overflow-x-auto max-h-72">
                  {sqlSchema}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Category Add / Edit Modal */}
      {catModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingCat ? 'Modifier la catégorie' : 'Nouvelle catégorie'}
              </h3>
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Type</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCatType('expense')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      catType === 'expense' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Dépense
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatType('income')}
                    className={`py-2 text-xs font-medium rounded-md transition-colors ${
                      catType === 'income' ? 'bg-white text-[#16A34A] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Recette
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nom de la catégorie
                </label>
                <input
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ex : Épargne & Projets"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Enveloppe mensuelle par défaut (€)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={catDefaultBudget}
                  onChange={(e) => setCatDefaultBudget(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {catType === 'income'
                    ? 'Objectif mensuel pré-rempli automatiquement chaque mois pour cette recette.'
                    : 'Plafond mensuel pré-rempli automatiquement chaque mois pour cette dépense.'}
                </p>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Couleur</span>
                <div className="flex flex-wrap gap-2">
                  {CATEGORY_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setCatColor(c.hex)}
                      title={c.label}
                      aria-label={c.label}
                      className={`w-7 h-7 rounded-lg transition-transform ${
                        catColor === c.hex
                          ? 'ring-2 ring-offset-2 ring-slate-900 scale-105'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Icône</span>
                <div className="grid grid-cols-8 gap-1.5">
                  {CATEGORY_ICONS.map((iconOpt) => {
                    const IconC = iconOpt.Component;
                    const active = catIcon === iconOpt.key;
                    return (
                      <button
                        key={iconOpt.key}
                        type="button"
                        onClick={() => setCatIcon(iconOpt.key)}
                        title={iconOpt.label}
                        aria-label={iconOpt.label}
                        className={`p-2 rounded-lg border flex items-center justify-center transition-colors ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <IconC className="w-4 h-4" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {catError && (
                <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {catError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={catSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {catSaving ? 'Enregistrement...' : editingCat ? 'Mettre à jour' : 'Créer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Payment Method Add / Edit Modal */}
      {pmModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingPm ? 'Modifier le moyen de paiement' : 'Nouveau moyen de paiement'}
              </h3>
              <button
                type="button"
                onClick={() => setPmModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-900 rounded-lg"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePaymentMethod} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nom du moyen de paiement
                </label>
                <div className="relative flex items-center">
                  <span className="absolute left-3 pointer-events-none flex items-center">
                    <PaymentMethodIcon name={pmName} className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    value={pmName}
                    onChange={(e) => setPmName(e.target.value)}
                    placeholder="Ex : Carte bancaire Visa, Virement, Espèces..."
                    className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
                    required
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Icône associée automatiquement :{' '}
                  <span className="font-medium text-slate-700">
                    {getPaymentMethodIconMeta(pmName).label}
                  </span>
                </p>
              </div>

              {pmError && (
                <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {pmError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPmModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={pmSaving}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {pmSaving ? 'Enregistrement...' : editingPm ? 'Mettre à jour' : 'Créer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
