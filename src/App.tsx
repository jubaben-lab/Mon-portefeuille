import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Database,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Plus,
  Settings,
  X,
} from 'lucide-react';
import type {
  AuthUser,
  BootstrapPayload,
  BudgetAlert,
  PaymentMethod,
  StorageStatus,
  Transaction,
  TransactionType,
} from './types.ts';
import {
  formatEUR,
  formatMonthLabel,
  getCurrentMonthKeyClient,
  shiftMonth,
} from './utils/format.ts';
import { fireBrowserBudgetNotification } from './utils/notifications.ts';
import { AuthView } from './components/AuthView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { BudgetsView } from './components/BudgetsView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { RecurringView } from './components/RecurringView.tsx';
import { type SettingsTab, SettingsView } from './components/SettingsView.tsx';
import { TransactionModal } from './components/TransactionModal.tsx';
import { type ImportKind, ImportModal } from './components/ImportModal.tsx';
import type {
  ParsedCategoryImport,
  ParsedPaymentMethodImport,
  ParsedTransactionImport,
} from './utils/importParser.ts';

type NavView = 'overview' | 'budgets' | 'transactions' | 'recurring' | 'settings';

interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone: 'info' | 'warning' | 'danger';
}

const TOKEN_STORAGE_KEY = 'mon_portefeuille_access_token';
const REFRESH_STORAGE_KEY = 'mon_portefeuille_refresh_token';

const VIEW_LABELS: Record<NavView, string> = {
  overview: "Vue d'ensemble",
  budgets: 'Budgets & Seuils',
  transactions: 'Transactions',
  recurring: 'Récurrences',
  settings: 'Paramètres',
};

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    localStorage.getItem(TOKEN_STORAGE_KEY)
  );
  const [initialStorageStatus, setInitialStorageStatus] = useState<StorageStatus | null>(null);

  const [monthKey, setMonthKey] = useState<string>(() => getCurrentMonthKeyClient());
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('categories');
  const [txCategoryFilter, setTxCategoryFilter] = useState<string>('all');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialKind, setImportInitialKind] = useState<ImportKind>('transactions');
  const [alertsMenuOpen, setAlertsMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const alertsMenuRef = useRef<HTMLDivElement | null>(null);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(REFRESH_STORAGE_KEY);
    setAccessToken(null);
    setAuthUser(null);
    setData(null);
  }, []);

  const apiFetch = useCallback(
    async (input: string, init: RequestInit = {}, tokenOverride?: string): Promise<Response> => {
      const token = tokenOverride ?? accessToken;
      const headers = new Headers(init.headers || {});
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(input, { ...init, headers });
      if (res.status === 401) {
        const refresh = localStorage.getItem(REFRESH_STORAGE_KEY);
        if (refresh) {
          const refreshRes = await fetch('/api/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: refresh }),
          });
          if (refreshRes.ok) {
            const refreshed = (await refreshRes.json()) as {
              user: AuthUser;
              access_token: string;
              refresh_token?: string;
            };
            localStorage.setItem(TOKEN_STORAGE_KEY, refreshed.access_token);
            if (refreshed.refresh_token) {
              localStorage.setItem(REFRESH_STORAGE_KEY, refreshed.refresh_token);
            }
            setAccessToken(refreshed.access_token);
            setAuthUser(refreshed.user);
            headers.set('Authorization', `Bearer ${refreshed.access_token}`);
            return fetch(input, { ...init, headers });
          }
        }
        clearSession();
      }
      return res;
    },
    [accessToken, clearSession]
  );

  // Check initial session on mount
  useEffect(() => {
    let active = true;
    async function checkSession() {
      setAuthChecking(true);
      try {
        const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
        const headers: HeadersInit = storedToken
          ? { Authorization: `Bearer ${storedToken}` }
          : {};
        const res = await fetch('/api/auth/session', { headers });
        const body = (await res.json()) as {
          user: AuthUser | null;
          storageStatus: StorageStatus;
        };
        if (!active) return;
        setInitialStorageStatus(body.storageStatus);

        if (body.user) {
          setAuthUser(body.user);
          setAccessToken(storedToken);
        } else {
          const refresh = localStorage.getItem(REFRESH_STORAGE_KEY);
          if (refresh && body.storageStatus.supabaseConfigured) {
            const rRes = await fetch('/api/auth/refresh', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ refresh_token: refresh }),
            });
            if (rRes.ok && active) {
              const refreshed = (await rRes.json()) as {
                user: AuthUser;
                access_token: string;
                refresh_token?: string;
              };
              localStorage.setItem(TOKEN_STORAGE_KEY, refreshed.access_token);
              if (refreshed.refresh_token) {
                localStorage.setItem(REFRESH_STORAGE_KEY, refreshed.refresh_token);
              }
              setAccessToken(refreshed.access_token);
              setAuthUser(refreshed.user);
              return;
            }
          }
          clearSession();
        }
      } catch {
        // Keep auth view reachable if check fails
      } finally {
        if (active) setAuthChecking(false);
      }
    }
    checkSession();
    return () => {
      active = false;
    };
  }, [clearSession]);

  const handleNewlyTriggeredAlerts = useCallback(
    (alerts?: BudgetAlert[]) => {
      if (!alerts || alerts.length === 0) return;
      for (const alert of alerts) {
        fireBrowserBudgetNotification(alert);
        const catName = alert.category_name || 'Catégorie';
        pushToast({
          title:
            alert.threshold >= 100
              ? `Dépassement de budget : ${catName}`
              : `Vigilance 80 % : ${catName}`,
          detail: `${formatEUR(alert.spent_amount)} dépensés sur ${formatEUR(alert.limit_amount)}`,
          tone: alert.threshold >= 100 ? 'danger' : 'warning',
        });
      }
    },
    [pushToast]
  );

  const fetchBootstrap = useCallback(
    async (targetMonth = monthKey, silent = false) => {
      if (!authUser) return;
      if (!silent) setLoading(true);
      setLoadError('');
      try {
        const res = await apiFetch(`/api/bootstrap?month=${encodeURIComponent(targetMonth)}`);
        if (!res.ok) {
          throw new Error(`Erreur serveur (${res.status})`);
        }
        const payload = (await res.json()) as BootstrapPayload;
        setData(payload);
        handleNewlyTriggeredAlerts(payload.newlyTriggeredAlerts);
      } catch (err) {
        setLoadError((err as Error).message || 'Impossible de charger vos données budgétaires.');
      } finally {
        setLoading(false);
      }
    },
    [authUser, monthKey, apiFetch, handleNewlyTriggeredAlerts]
  );

  useEffect(() => {
    if (authUser) {
      fetchBootstrap(monthKey, false);
    }
  }, [authUser, monthKey, fetchBootstrap]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (alertsMenuRef.current && !alertsMenuRef.current.contains(e.target as Node)) {
        setAlertsMenuOpen(false);
      }
    }
    if (alertsMenuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [alertsMenuOpen]);

  const unreadAlerts = useMemo(
    () => (data?.alerts || []).filter((a) => !a.is_read),
    [data]
  );

  function handleAuthenticated(payload: {
    user: AuthUser;
    access_token: string;
    refresh_token?: string;
  }) {
    localStorage.setItem(TOKEN_STORAGE_KEY, payload.access_token);
    if (payload.refresh_token) {
      localStorage.setItem(REFRESH_STORAGE_KEY, payload.refresh_token);
    }
    setAccessToken(payload.access_token);
    setAuthUser(payload.user);
  }

  function handleContinueLocalDemo() {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'local-demo-token');
    localStorage.removeItem(REFRESH_STORAGE_KEY);
    setAccessToken('local-demo-token');
    setAuthUser({
      id: 'local-demo',
      email: 'demo@monportefeuille.fr',
      full_name: 'Compte local',
      mode: 'local',
    });
  }

  async function handleSignOut() {
    await apiFetch('/api/auth/signout', { method: 'POST' }).catch(() => {});
    clearSession();
    setActiveView('overview');
  }

  async function handleSaveTransaction(payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    occurred_on: string;
    label: string;
    payment_method: string;
    category_id: string;
  }) {
    const isEdit = Boolean(payload.id);
    const res = await apiFetch(
      isEdit ? `/api/transactions/${payload.id}` : '/api/transactions',
      {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Échec de la sauvegarde.');
    }
    const result = (await res.json()) as { newlyTriggeredAlerts?: BudgetAlert[] };
    const txMonth = payload.occurred_on.slice(0, 7);
    if (txMonth !== monthKey) {
      setMonthKey(txMonth);
    } else {
      await fetchBootstrap(monthKey, true);
    }
    handleNewlyTriggeredAlerts(result.newlyTriggeredAlerts);
    pushToast({
      title: isEdit ? 'Opération mise à jour' : 'Opération enregistrée',
      detail: `${payload.label} · ${formatEUR(payload.amount)}`,
      tone: 'info',
    });
  }

  async function handleDeleteTransaction(id: string) {
    const res = await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Suppression impossible.');
    await fetchBootstrap(monthKey, true);
    pushToast({ title: 'Opération supprimée', tone: 'info' });
  }

  async function handleSaveBudget(categoryId: string, limitAmount: number) {
    const res = await apiFetch('/api/budgets', {
      method: 'PUT',
      body: JSON.stringify({
        month_key: monthKey,
        category_id: categoryId,
        limit_amount: limitAmount,
      }),
    });
    if (!res.ok) throw new Error('Impossible de mettre à jour le plafond.');
    const result = (await res.json()) as { newlyTriggeredAlerts?: BudgetAlert[] };
    await fetchBootstrap(monthKey, true);
    handleNewlyTriggeredAlerts(result.newlyTriggeredAlerts);
    pushToast({
      title: 'Enveloppe mensuelle mise à jour',
      detail: formatEUR(limitAmount),
      tone: 'info',
    });
  }

  async function handleCreateCategory(payload: {
    name: string;
    type: TransactionType;
    color: string;
    icon: string;
    default_budget: number;
  }) {
    const res = await apiFetch('/api/categories', {
      method: 'POST',
      body: JSON.stringify({ ...payload, month_key: monthKey }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Création impossible.');
    }
    await fetchBootstrap(monthKey, true);
    pushToast({ title: `Catégorie « ${payload.name} » créée`, tone: 'info' });
  }

  async function handleUpdateCategory(
    id: string,
    payload: {
      name: string;
      type: TransactionType;
      color: string;
      icon: string;
      default_budget: number;
    }
  ) {
    const res = await apiFetch(`/api/categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ ...payload, month_key: monthKey }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Modification impossible.');
    }
    await fetchBootstrap(monthKey, true);
    pushToast({ title: `Catégorie « ${payload.name} » mise à jour`, tone: 'info' });
  }

  async function handleDeleteCategory(id: string) {
    const res = await apiFetch(`/api/categories/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Suppression impossible.');
    await fetchBootstrap(monthKey, true);
    pushToast({ title: 'Catégorie supprimée', tone: 'info' });
  }

  async function handleSeedCategories() {
    const res = await apiFetch('/api/categories/seed', {
      method: 'POST',
      body: JSON.stringify({ month_key: monthKey }),
    });
    if (res.ok) {
      await fetchBootstrap(monthKey, true);
      pushToast({ title: 'Catégories par défaut importées', tone: 'info' });
    }
  }

  async function handleCreateRecurring(payload: {
    type: TransactionType;
    label: string;
    amount: number;
    category_id: string;
    day_of_month: number;
    start_month: string;
  }) {
    const res = await apiFetch('/api/recurring', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Création impossible.');
    }
    const result = (await res.json()) as { newlyTriggeredAlerts?: BudgetAlert[] };
    await fetchBootstrap(monthKey, true);
    handleNewlyTriggeredAlerts(result.newlyTriggeredAlerts);
    pushToast({ title: `Récurrence « ${payload.label} » activée`, tone: 'info' });
  }

  async function handleUpdateRecurring(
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
  ) {
    const res = await apiFetch(`/api/recurring/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Modification impossible.');
    await fetchBootstrap(monthKey, true);
  }

  async function handleDeleteRecurring(id: string) {
    const res = await apiFetch(`/api/recurring/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Suppression impossible.');
    await fetchBootstrap(monthKey, true);
    pushToast({ title: 'Règle récurrente supprimée', tone: 'info' });
  }

  async function handleSyncRecurring(): Promise<number> {
    const res = await apiFetch('/api/recurring/sync', {
      method: 'POST',
      body: JSON.stringify({ month_key: monthKey }),
    });
    if (!res.ok) return 0;
    const result = (await res.json()) as {
      generatedCount: number;
      newlyTriggeredAlerts?: BudgetAlert[];
    };
    await fetchBootstrap(monthKey, true);
    handleNewlyTriggeredAlerts(result.newlyTriggeredAlerts);
    pushToast({
      title:
        result.generatedCount > 0
          ? `${result.generatedCount} opération(s) récurrente(s) générée(s)`
          : 'Toutes les récurrences du mois sont déjà à jour',
      tone: 'info',
    });
    return result.generatedCount;
  }

  async function handleMarkAllAlertsRead() {
    const ids = unreadAlerts.map((a) => a.id);
    if (ids.length === 0) return;
    await apiFetch('/api/alerts/read', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
    await fetchBootstrap(monthKey, true);
  }

  async function handleImportCategories(items: ParsedCategoryImport[]) {
    const res = await apiFetch('/api/import/categories', {
      method: 'POST',
      body: JSON.stringify({ items, month_key: monthKey }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `Échec de l'import des catégories (HTTP ${res.status}).`);
    }
    const result = (await res.json()) as { createdCount: number; skippedCount: number };
    await fetchBootstrap(monthKey, true);
    pushToast({
      title: `${result.createdCount} catégorie(s) importée(s)`,
      detail:
        result.skippedCount > 0
          ? `${result.skippedCount} déjà existante(s) ignorée(s)`
          : undefined,
      tone: 'info',
    });
  }

  async function handleImportTransactions(items: ParsedTransactionImport[]) {
    const res = await apiFetch('/api/import/transactions', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `Échec de l'import des opérations (HTTP ${res.status}).`);
    }
    const result = (await res.json()) as {
      importedCount: number;
      createdCategoriesCount: number;
      createdPaymentMethodsCount?: number;
      newlyTriggeredAlerts?: BudgetAlert[];
    };
    await fetchBootstrap(monthKey, true);
    handleNewlyTriggeredAlerts(result.newlyTriggeredAlerts);
    const details: string[] = [];
    if (result.createdCategoriesCount > 0) {
      details.push(`${result.createdCategoriesCount} catégorie(s) créée(s)`);
    }
    if (result.createdPaymentMethodsCount && result.createdPaymentMethodsCount > 0) {
      details.push(`${result.createdPaymentMethodsCount} moyen(s) de paiement ajouté(s)`);
    }
    pushToast({
      title: `${result.importedCount} opération(s) importée(s)`,
      detail: details.length > 0 ? details.join(' · ') : undefined,
      tone: 'info',
    });
  }

  async function handleCreatePaymentMethod(name: string): Promise<PaymentMethod> {
    const res = await apiFetch('/api/payment-methods', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Création impossible.');
    }
    const body = (await res.json()) as { paymentMethod: PaymentMethod };
    await fetchBootstrap(monthKey, true);
    pushToast({ title: `Moyen de paiement « ${body.paymentMethod.name} » ajouté`, tone: 'info' });
    return body.paymentMethod;
  }

  async function handleUpdatePaymentMethod(id: string, name: string) {
    const res = await apiFetch(`/api/payment-methods/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Modification impossible.');
    }
    await fetchBootstrap(monthKey, true);
    pushToast({ title: `Moyen de paiement « ${name} » mis à jour`, tone: 'info' });
  }

  async function handleDeletePaymentMethod(id: string) {
    const res = await apiFetch(`/api/payment-methods/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Suppression impossible.');
    await fetchBootstrap(monthKey, true);
    pushToast({ title: 'Moyen de paiement supprimé', tone: 'info' });
  }

  async function handleSeedPaymentMethods() {
    const res = await apiFetch('/api/payment-methods/seed', { method: 'POST' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      pushToast({
        title: 'Ajout impossible',
        detail: body.error || 'Vérifiez les tables Supabase.',
        tone: 'danger',
      });
      return;
    }
    await fetchBootstrap(monthKey, true);
    pushToast({ title: 'Moyens de paiement par défaut ajoutés', tone: 'info' });
  }

  async function handleImportPaymentMethods(items: ParsedPaymentMethodImport[]) {
    const res = await apiFetch('/api/import/payment-methods', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(
        body.error || `Échec de l'import des moyens de paiement (HTTP ${res.status}).`
      );
    }
    const result = (await res.json()) as { createdCount: number; skippedCount: number };
    await fetchBootstrap(monthKey, true);
    pushToast({
      title: `${result.createdCount} moyen(s) de paiement importé(s)`,
      detail:
        result.skippedCount > 0
          ? `${result.skippedCount} déjà existant(s) ignoré(s)`
          : undefined,
      tone: 'info',
    });
  }

  const navItems: {
    id: NavView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'overview', label: "Vue d'ensemble", icon: LayoutDashboard },
    { id: 'budgets', label: 'Budgets & Seuils', icon: PiggyBank },
    { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
    { id: 'recurring', label: 'Récurrences', icon: CalendarClock },
    { id: 'settings', label: 'Paramètres', icon: Settings },
  ];

  function selectNav(view: NavView, nextSettingsTab?: SettingsTab) {
    if (view === 'transactions') setTxCategoryFilter('all');
    if (nextSettingsTab) setSettingsTab(nextSettingsTab);
    setActiveView(view);
    setMobileNavOpen(false);
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-500">Vérification de la session...</div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthView
        storageStatus={initialStorageStatus}
        onAuthenticated={handleAuthenticated}
        onContinueLocalDemo={handleContinueLocalDemo}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex">
      {/* Mobile Sidebar Overlay */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/35 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          {/* Single-element Wordmark */}
          <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200">
            <button
              type="button"
              onClick={() => selectNav('overview')}
              className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              Mon portefeuille
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
              aria-label="Fermer le menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Month Switcher */}
          <div className="px-4 py-4 border-b border-slate-100">
            <span className="block px-2 text-[11px] font-medium text-slate-500 mb-1.5">
              Période budgétaire
            </span>
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg p-1">
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-colors"
                aria-label="Mois précédent"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-slate-900 whitespace-nowrap px-2">
                {formatMonthLabel(monthKey)}
              </span>
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-white rounded-md transition-colors"
                aria-label="Mois suivant"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="p-4 space-y-1" aria-label="Navigation principale">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectNav(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Account & Storage Footer */}
        <div className="p-4 border-t border-slate-100 space-y-2">
          <button
            type="button"
            onClick={() => selectNav('settings', 'supabase')}
            className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors space-y-0.5"
          >
            <span className="block text-[11px] font-medium text-slate-500">
              {authUser.mode === 'supabase' ? 'Compte Supabase' : 'Mode local'}
            </span>
            <span className="block text-xs font-semibold text-slate-900 truncate">
              {authUser.full_name || authUser.email}
            </span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Se déconnecter
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                Mon portefeuille
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">
                {VIEW_LABELS[activeView]}
              </h1>
              <span className="text-slate-300 hidden md:inline" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-slate-500 hidden md:inline whitespace-nowrap">
                {formatMonthLabel(monthKey)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notification Bell Popover */}
            <div className="relative" ref={alertsMenuRef}>
              <button
                type="button"
                onClick={() => setAlertsMenuOpen((v) => !v)}
                className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                aria-label="Alertes de dépassement"
              >
                <Bell className="w-4 h-4" />
                {unreadAlerts.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {unreadAlerts.length}
                  </span>
                )}
              </button>

              {alertsMenuOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Alertes budgétaires ({data?.alerts.length || 0})
                    </span>
                    {unreadAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllAlertsRead}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900"
                      >
                        Tout marquer lu
                      </button>
                    )}
                  </div>

                  {!data || data.alerts.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Aucune alerte de seuil pour {formatMonthLabel(monthKey)}.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                      {data.alerts.map((alert) => {
                        const is100 = alert.threshold >= 100;
                        return (
                          <button
                            key={alert.id}
                            type="button"
                            onClick={() => {
                              setAlertsMenuOpen(false);
                              selectNav('budgets');
                            }}
                            className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-3 ${
                              alert.is_read ? 'opacity-70' : ''
                            }`}
                          >
                            <AlertTriangle
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                is100 ? 'text-[#DC2626]' : 'text-[#D97706]'
                              }`}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-slate-900">
                                {is100 ? 'Budget dépassé (100 %+)' : 'Vigilance seuil 80 %'} ·{' '}
                                {alert.category_name || 'Catégorie'}
                              </p>
                              <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                                {formatEUR(alert.spent_amount)} sur {formatEUR(alert.limit_amount)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingTx(null);
                setTxModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouvelle opération
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1240px] w-full mx-auto space-y-6">
          {/* Missing Supabase Tables Callout */}
          {data?.storageStatus.tablesMissing && activeView !== 'settings' && (
            <div className="bg-white border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Tables Supabase à initialiser
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Votre compte Supabase Auth est connecté, mais les tables de Mon portefeuille ne sont pas encore créées.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => selectNav('settings', 'supabase')}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
              >
                Copier le script SQL
              </button>
            </div>
          )}

          {/* First-time Supabase User Seed Callout */}
          {data &&
            data.storageStatus.mode === 'supabase' &&
            !data.storageStatus.tablesMissing &&
            data.categories.length === 0 &&
            activeView !== 'settings' && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Bienvenue dans votre espace personnel
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Créez vos propres catégories dans Paramètres ou importez un jeu de catégories françaises prêtes à l&apos;emploi.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSeedCategories}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap"
                  >
                    Importer les catégories par défaut
                  </button>
                  <button
                    type="button"
                    onClick={() => selectNav('settings', 'categories')}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    Gérer dans Paramètres
                  </button>
                </div>
              </div>
            )}

          {loadError ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-[#DC2626]">{loadError}</p>
              <button
                type="button"
                onClick={() => fetchBootstrap(monthKey, false)}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg"
              >
                Réessayer
              </button>
            </div>
          ) : loading && !data ? (
            <div className="space-y-6 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 h-80 bg-white border border-slate-200 rounded-xl" />
                <div className="lg:col-span-5 h-80 bg-white border border-slate-200 rounded-xl" />
              </div>
            </div>
          ) : data ? (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  monthKey={monthKey}
                  categories={data.categories}
                  budgets={data.budgets}
                  transactions={data.transactions}
                  alerts={data.alerts}
                  history={data.history}
                  onOpenNewTransaction={() => {
                    setEditingTx(null);
                    setTxModalOpen(true);
                  }}
                  onNavigateToBudgets={() => selectNav('budgets')}
                  onNavigateToTransactions={(catId) => {
                    setTxCategoryFilter(catId || 'all');
                    setActiveView('transactions');
                  }}
                />
              )}

              {activeView === 'budgets' && (
                <BudgetsView
                  monthKey={monthKey}
                  categories={data.categories}
                  budgets={data.budgets}
                  transactions={data.transactions}
                  onSaveBudget={handleSaveBudget}
                  onNavigateToCategoriesSettings={() => selectNav('settings', 'categories')}
                  onNavigateToCategoryTransactions={(catId) => {
                    setTxCategoryFilter(catId);
                    setActiveView('transactions');
                  }}
                />
              )}

              {activeView === 'transactions' && (
                <TransactionsView
                  categories={data.categories}
                  paymentMethods={data.paymentMethods}
                  transactions={data.transactions}
                  initialCategoryFilter={txCategoryFilter}
                  onOpenNew={() => {
                    setEditingTx(null);
                    setTxModalOpen(true);
                  }}
                  onOpenImport={() => {
                    setImportInitialKind('transactions');
                    setImportModalOpen(true);
                  }}
                  onEdit={(tx) => {
                    setEditingTx(tx);
                    setTxModalOpen(true);
                  }}
                  onDelete={handleDeleteTransaction}
                />
              )}

              {activeView === 'recurring' && (
                <RecurringView
                  monthKey={monthKey}
                  categories={data.categories}
                  rules={data.recurringRules}
                  onCreateRule={handleCreateRecurring}
                  onUpdateRule={handleUpdateRecurring}
                  onDeleteRule={handleDeleteRecurring}
                  onSyncMonth={handleSyncRecurring}
                />
              )}

              {activeView === 'settings' && (
                <SettingsView
                  key={settingsTab}
                  initialTab={settingsTab}
                  categories={data.categories}
                  paymentMethods={data.paymentMethods}
                  storageStatus={data.storageStatus}
                  sqlSchema={data.sqlSchema}
                  onCreateCategory={handleCreateCategory}
                  onUpdateCategory={handleUpdateCategory}
                  onDeleteCategory={handleDeleteCategory}
                  onSeedCategories={handleSeedCategories}
                  onOpenImportCategories={() => {
                    setImportInitialKind('categories');
                    setImportModalOpen(true);
                  }}
                  onCreatePaymentMethod={async (name) => {
                    await handleCreatePaymentMethod(name);
                  }}
                  onUpdatePaymentMethod={handleUpdatePaymentMethod}
                  onDeletePaymentMethod={handleDeletePaymentMethod}
                  onSeedPaymentMethods={handleSeedPaymentMethods}
                  onOpenImportPaymentMethods={() => {
                    setImportInitialKind('payment_methods');
                    setImportModalOpen(true);
                  }}
                  onRefreshConnection={() => fetchBootstrap(monthKey, true)}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      {/* Add / Edit Transaction Modal */}
      {data && (
        <TransactionModal
          isOpen={txModalOpen}
          monthKey={monthKey}
          categories={data.categories}
          paymentMethods={data.paymentMethods}
          budgets={data.budgets}
          transactions={data.transactions}
          editingTransaction={editingTx}
          onClose={() => {
            setTxModalOpen(false);
            setEditingTx(null);
          }}
          onCreatePaymentMethod={handleCreatePaymentMethod}
          onOpenImportPaymentMethods={() => {
            setImportInitialKind('payment_methods');
            setImportModalOpen(true);
          }}
          onSave={handleSaveTransaction}
        />
      )}

      {/* Import Categories / Transactions / Payment Methods Modal */}
      {data && (
        <ImportModal
          key={`${importInitialKind}-${importModalOpen ? 'open' : 'closed'}`}
          isOpen={importModalOpen}
          initialKind={importInitialKind}
          existingCategories={data.categories}
          existingPaymentMethods={data.paymentMethods}
          onClose={() => setImportModalOpen(false)}
          onImportCategories={handleImportCategories}
          onImportPaymentMethods={handleImportPaymentMethods}
          onImportTransactions={handleImportTransactions}
        />
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto bg-white border rounded-xl shadow-lg p-3.5 flex items-start justify-between gap-3 ${
                toast.tone === 'danger'
                  ? 'border-red-200'
                  : toast.tone === 'warning'
                  ? 'border-amber-200'
                  : 'border-slate-200'
              }`}
            >
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold ${
                    toast.tone === 'danger'
                      ? 'text-[#DC2626]'
                      : toast.tone === 'warning'
                      ? 'text-[#D97706]'
                      : 'text-slate-900'
                  }`}
                >
                  {toast.title}
                </p>
                {toast.detail && (
                  <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                    {toast.detail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="p-1 text-slate-400 hover:text-slate-900"
                aria-label="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
