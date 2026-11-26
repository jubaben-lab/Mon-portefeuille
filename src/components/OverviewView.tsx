import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  BudgetAlert,
  Category,
  MonthlyBudget,
  MonthlyHistoryPoint,
  Transaction,
} from '../types.ts';
import { formatDateShort, formatEUR, formatEURCompact } from '../utils/format.ts';
import { CategoryIcon, PaymentMethodIcon } from '../utils/icons.tsx';

interface OverviewViewProps {
  monthKey: string;
  categories: Category[];
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  alerts: BudgetAlert[];
  history: MonthlyHistoryPoint[];
  onOpenNewTransaction: () => void;
  onNavigateToBudgets: () => void;
  onNavigateToTransactions: (filterCategoryId?: string) => void;
}

export function OverviewView({
  categories,
  budgets,
  transactions,
  history,
  onOpenNewTransaction,
  onNavigateToBudgets,
  onNavigateToTransactions,
}: OverviewViewProps) {
  const [breakdownType, setBreakdownType] = useState<'expense' | 'income'>('expense');
  const [chartMode, setChartMode] = useState<'distribution' | 'budget_vs_actual'>('distribution');

  const totals = useMemo(() => {
    const incomeCents = transactions
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + Math.round(t.amount * 100), 0);
    const expenseCents = transactions
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + Math.round(t.amount * 100), 0);
    const expenseCategoryIds = new Set(
      categories.filter((c) => c.type === 'expense').map((c) => c.id)
    );
    const allocatedCents = budgets
      .filter((b) => expenseCategoryIds.has(b.category_id))
      .reduce((acc, b) => acc + Math.round(b.limit_amount * 100), 0);

    const income = incomeCents / 100;
    const expense = expenseCents / 100;
    const allocated = allocatedCents / 100;
    const net = (incomeCents - expenseCents) / 100;
    const budgetUsagePct = allocated > 0 ? (expense / allocated) * 100 : 0;
    const savingsRate = income > 0 ? ((income - expense) / income) * 100 : 0;

    return { income, expense, allocated, net, budgetUsagePct, savingsRate };
  }, [transactions, budgets, categories]);

  const categoryRows = useMemo(() => {
    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === breakdownType) {
        spentByCat.set(tx.category_id, (spentByCat.get(tx.category_id) || 0) + tx.amount);
      }
    }

    return categories
      .filter((c) => c.type === breakdownType)
      .map((cat) => {
        const amount = spentByCat.get(cat.id) || 0;
        const budget = budgets.find((b) => b.category_id === cat.id)?.limit_amount ?? 0;
        const ratio = budget > 0 ? (amount / budget) * 100 : 0;
        return {
          category: cat,
          name: cat.name,
          color: cat.color,
          amount: Math.round(amount * 100) / 100,
          budget: Math.round(budget * 100) / 100,
          ratio,
        };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [categories, transactions, budgets, breakdownType]);

  const pieData = useMemo(() => {
    const nonZero = categoryRows.filter((r) => r.amount > 0);
    const total = nonZero.reduce((acc, r) => acc + r.amount, 0);
    return nonZero.map((r) => ({
      ...r,
      share: total > 0 ? (r.amount / total) * 100 : 0,
    }));
  }, [categoryRows]);

  const budgetComparisonData = useMemo(() => {
    return categoryRows
      .filter((r) => r.budget > 0 || r.amount > 0)
      .map((r) => ({
        name: r.name.length > 14 ? `${r.name.slice(0, 13)}…` : r.name,
        fullName: r.name,
        Prévu: r.budget,
        Réel: r.amount,
        ratio: r.ratio,
      }));
  }, [categoryRows]);

  const watchList = useMemo(() => {
    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === 'expense') {
        spentByCat.set(tx.category_id, (spentByCat.get(tx.category_id) || 0) + tx.amount);
      }
    }

    return categories
      .filter((c) => c.type === 'expense')
      .map((cat) => {
        const limit = budgets.find((b) => b.category_id === cat.id)?.limit_amount ?? 0;
        const spent = spentByCat.get(cat.id) || 0;
        const ratio = limit > 0 ? (spent / limit) * 100 : 0;
        return { category: cat, limit, spent, ratio };
      })
      .filter((item) => item.limit > 0)
      .sort((a, b) => b.ratio - a.ratio);
  }, [categories, budgets, transactions]);

  const atRiskCount = watchList.filter((w) => w.ratio >= 80).length;
  const recentTransactions = transactions.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* KPI Strip — 4 columns */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Recettes du mois</span>
            <ArrowUpRight className="w-4 h-4 text-[#16A34A]" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#16A34A]">
            {formatEUR(totals.income)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {transactions.filter((t) => t.type === 'income').length} opération(s) enregistrée(s)
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Dépenses engagées</span>
            <ArrowDownRight className="w-4 h-4 text-slate-700" />
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatEUR(totals.expense)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {totals.allocated > 0
              ? `${Math.round(totals.budgetUsagePct)} % du budget alloué`
              : 'Aucun plafond défini'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Budget mensuel alloué</span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {atRiskCount > 0 ? `${atRiskCount} alerte(s)` : 'Nominal'}
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900">
            {formatEUR(totals.allocated)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            Reste : {formatEUR(totals.allocated - totals.expense)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Solde net du mois</span>
            <span
              className={`text-xs font-medium ${
                totals.net >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {totals.net >= 0 ? 'Excédent' : 'Déficit'}
            </span>
          </div>
          <p
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              totals.net >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
            }`}
          >
            {formatEUR(totals.net)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            Taux d&apos;épargne : {totals.income > 0 ? `${Math.round(totals.savingsRate)} %` : '—'}
          </p>
        </div>
      </section>

      {/* Alert Banner if any category >= 80% */}
      {atRiskCount > 0 && (
        <section className="bg-white border border-amber-200 rounded-xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {atRiskCount} catégorie{atRiskCount > 1 ? 's' : ''} proche{atRiskCount > 1 ? 's' : ''} ou au-dessus du plafond mensuel
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {watchList
                    .filter((w) => w.ratio >= 80)
                    .map((w) => `${w.category.name} (${Math.round(w.ratio)} %)`)
                    .join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigateToBudgets}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Ajuster les enveloppes
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 6-Month Cashflow Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-5 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Recettes et dépenses sur 6 mois
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Comparatif mensuel des flux entrants et sortants
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A]" />
                Recettes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F172A]" />
                Dépenses
              </span>
            </div>
          </div>

          <div className="h-[290px] w-full pt-5">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={history} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  tickFormatter={(v) => formatEURCompact(Number(v))}
                  width={62}
                />
                <Tooltip
                  cursor={{ fill: '#F8FAFC' }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-xs space-y-1">
                        <p className="font-semibold text-slate-900 capitalize">{label}</p>
                        {payload.map((entry) => (
                          <div
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-5 font-mono tabular-nums"
                          >
                            <span className="text-slate-600">{entry.name}</span>
                            <span className="font-medium text-slate-900">
                              {formatEUR(Number(entry.value || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    );
                  }}
                />
                <Bar dataKey="income" name="Recettes" fill="#16A34A" radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="expense" name="Dépenses" fill="#0F172A" radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category Breakdown & Budget vs Actual */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Analyse par catégorie
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {breakdownType === 'expense' ? 'Dépenses du mois' : 'Recettes du mois'}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setBreakdownType('expense')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  breakdownType === 'expense'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Dépenses
              </button>
              <button
                type="button"
                onClick={() => setBreakdownType('income')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  breakdownType === 'income'
                    ? 'bg-white text-[#16A34A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Recettes
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 pt-3">
            <button
              type="button"
              onClick={() => setChartMode('distribution')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                chartMode === 'distribution'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Répartition
            </button>
            <button
              type="button"
              onClick={() => setChartMode('budget_vs_actual')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                chartMode === 'budget_vs_actual'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Budget vs Réel
            </button>
          </div>

          {chartMode === 'budget_vs_actual' ? (
            <div className="h-[260px] w-full pt-4">
              {budgetComparisonData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Aucune donnée budgétaire pour ce mois.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={budgetComparisonData} layout="vertical" margin={{ left: 6, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" />
                    <XAxis
                      type="number"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748B', fontSize: 11 }}
                      tickFormatter={(v) => formatEURCompact(Number(v))}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      width={95}
                      tick={{ fill: '#334155', fontSize: 11 }}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const item = payload[0].payload as (typeof budgetComparisonData)[number];
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-xs space-y-1">
                            <p className="font-semibold text-slate-900">{item.fullName}</p>
                            <p className="font-mono tabular-nums text-slate-600">
                              Prévu : {formatEUR(item.Prévu)}
                            </p>
                            <p className="font-mono tabular-nums text-slate-900 font-medium">
                              Réel : {formatEUR(item.Réel)} ({Math.round(item.ratio)} %)
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="Prévu" fill="#CBD5E1" radius={[0, 3, 3, 0]} barSize={9} />
                    <Bar dataKey="Réel" radius={[0, 3, 3, 0]} barSize={9}>
                      {budgetComparisonData.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={
                            breakdownType === 'income'
                              ? entry.ratio >= 100
                                ? '#16A34A'
                                : '#0F172A'
                              : entry.ratio >= 100
                              ? '#DC2626'
                              : entry.ratio >= 80
                              ? '#D97706'
                              : '#0F172A'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          ) : pieData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
              <p className="text-sm text-slate-600">
                Aucune {breakdownType === 'expense' ? 'dépense' : 'recette'} ce mois-ci.
              </p>
              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter une opération
              </button>
            </div>
          ) : (
            <div className="pt-4 space-y-4">
              <div className="h-[175px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="amount"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {pieData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} stroke="#FFFFFF" strokeWidth={2} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const d = payload[0].payload as (typeof pieData)[number];
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-2.5 text-xs">
                            <p className="font-semibold text-slate-900">{d.name}</p>
                            <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                              {formatEUR(d.amount)} · {Math.round(d.share)} %
                            </p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-slate-100">
                {pieData.slice(0, 5).map((item) => (
                  <button
                    key={item.category.id}
                    type="button"
                    onClick={() => onNavigateToTransactions(item.category.id)}
                    className="w-full py-2 flex items-center justify-between text-xs hover:bg-slate-50 transition-colors px-1 rounded"
                  >
                    <span className="flex items-center gap-2 text-slate-700 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 font-medium shrink-0 ml-3">
                      {formatEUR(item.amount)} · {Math.round(item.share)} %
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Split: Budget Watch & Recent Transactions */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Suivi des plafonds par catégorie
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Seuils d&apos;alerte automatiques à 80 % et 100 %
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToBudgets}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Tout gérer
            </button>
          </div>

          {watchList.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Aucun plafond mensuel configuré. Rendez-vous dans Budgets & Seuils.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {watchList.slice(0, 6).map(({ category, limit, spent, ratio }) => {
                const isOver = ratio >= 100;
                const isWarn = ratio >= 80 && ratio < 100;
                const barWidth = Math.min(100, Math.round(ratio));
                return (
                  <div key={category.id} className="py-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CategoryIcon
                          iconKey={category.icon}
                          className="w-4 h-4 shrink-0"
                          style={{ color: category.color }}
                        />
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {category.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs shrink-0">
                        <span
                          className={`font-medium ${
                            isOver
                              ? 'text-[#DC2626]'
                              : isWarn
                              ? 'text-[#D97706]'
                              : 'text-[#16A34A]'
                          }`}
                        >
                          {isOver ? 'Dépassement' : isWarn ? 'Vigilance 80 %' : 'Maîtrisé'}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-900">
                          {formatEUR(spent)} / {formatEUR(limit)}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          isOver ? 'bg-[#DC2626]' : isWarn ? 'bg-[#D97706]' : 'bg-[#16A34A]'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Dernières opérations</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Mouvements les plus récents du mois sélectionné
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateToTransactions()}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Voir le journal
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <CheckCircle2 className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500">Aucune opération enregistrée pour ce mois.</p>
              <button
                type="button"
                onClick={onOpenNewTransaction}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Enregistrer une opération
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentTransactions.map((tx) => {
                const cat = categories.find((c) => c.id === tx.category_id);
                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 px-1 rounded transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{tx.label}</p>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span>{cat?.name || 'Catégorie'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDateShort(tx.occurred_on)}
                        </span>
                        {tx.payment_method && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <PaymentMethodIcon
                                name={tx.payment_method}
                                className="w-3 h-3 shrink-0"
                              />
                              <span>{tx.payment_method}</span>
                            </span>
                          </>
                        )}
                        {tx.recurring_rule_id && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Récurrente</span>
                          </>
                        )}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-mono tabular-nums font-medium shrink-0 ${
                        tx.type === 'income' ? 'text-[#16A34A]' : 'text-slate-900'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatEUR(tx.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
