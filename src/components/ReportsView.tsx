import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileSpreadsheet,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Category,
  ComparativeReportPayload,
  ComparativeReportRow,
  PaymentMethod,
  ReportJournalPayload,
  Transaction,
} from '../types.ts';
import {
  formatDateShort,
  formatEUR,
  formatMonthLabel,
  getCurrentMonthKeyClient,
  shiftMonth,
} from '../utils/format.ts';
import { CategoryIcon, PaymentMethodIcon } from '../utils/icons.tsx';
import { MonthPickerTrigger } from './MonthPickerPopover.tsx';

export type ReportsTab = 'comparative' | 'summary' | 'journal';

interface ReportsViewProps {
  activeTab: ReportsTab;
  onTabChange: (tab: ReportsTab) => void;
  currentMonthKey: string;
  minMonth: string;
  maxMonth: string;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  refreshTrigger: number;
  onSaveBudgetForMonth: (
    targetMonthKey: string,
    categoryId: string,
    limitAmount: number
  ) => Promise<void>;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => Promise<void>;
  onNavigateToMonthCategory: (targetMonthKey: string, categoryId: string) => void;
  onNavigateToMonth: (targetMonthKey: string) => void;
  onNavigateToSettingsCategories: () => void;
}

type ReportTypeFilter = 'all' | 'expense' | 'income';

const FRENCH_MONTHS_UPPER = [
  'JANVIER',
  'FÉVRIER',
  'MARS',
  'AVRIL',
  'MAI',
  'JUIN',
  'JUILLET',
  'AOÛT',
  'SEPTEMBRE',
  'OCTOBRE',
  'NOVEMBRE',
  'DÉCEMBRE',
];

function parseMonthHeader(monthKey: string): {
  year: string;
  monthNumber: number;
  monthNameUpper: string;
} {
  const [year, mStr] = monthKey.split('-');
  const monthNumber = Number(mStr) || 1;
  return {
    year,
    monthNumber,
    monthNameUpper: FRENCH_MONTHS_UPPER[monthNumber - 1] || monthKey,
  };
}

function formatCellAmount(value: number): string {
  if (Math.abs(value) < 0.005) {
    return '- €';
  }
  return formatEUR(value);
}

function formatSignedEUR(value: number): string {
  if (Math.abs(value) < 0.005) {
    return formatEUR(0);
  }
  return `${value > 0 ? '+' : ''}${formatEUR(value)}`;
}

function formatCsvNumber(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function escapeCsvField(value: string): string {
  if (value.includes(';') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function clampMonthToBounds(mk: string, min: string, max: string): string {
  if (mk < min) return min;
  if (mk > max) return max;
  return mk;
}

export function ReportsView({
  activeTab,
  onTabChange,
  currentMonthKey,
  minMonth,
  maxMonth,
  categories,
  paymentMethods,
  apiFetch,
  refreshTrigger,
  onSaveBudgetForMonth,
  onEditTransaction,
  onDeleteTransaction,
  onNavigateToMonthCategory,
  onNavigateToMonth,
  onNavigateToSettingsCategories,
}: ReportsViewProps) {
  const [startMonth, setStartMonth] = useState<string>(() => {
    const clampedEnd = clampMonthToBounds(currentMonthKey, minMonth, maxMonth);
    return clampMonthToBounds(shiftMonth(clampedEnd, -5), minMonth, clampedEnd);
  });
  const [endMonth, setEndMonth] = useState<string>(() =>
    clampMonthToBounds(currentMonthKey, minMonth, maxMonth)
  );
  const [typeFilter, setTypeFilter] = useState<ReportTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [hideZeroRows, setHideZeroRows] = useState(false);

  // Synthèse options
  const [openingBalanceInput, setOpeningBalanceInput] = useState<string>('0');

  // Journal options & filters
  const [journalSearch, setJournalSearch] = useState('');
  const [journalTypeFilter, setJournalTypeFilter] = useState<ReportTypeFilter>('all');
  const [journalCategoryFilter, setJournalCategoryFilter] = useState<string>('all');
  const [journalPaymentMethodFilter, setJournalPaymentMethodFilter] = useState<string>('all');
  const [journal, setJournal] = useState<ReportJournalPayload | null>(null);
  const [journalLoading, setJournalLoading] = useState(false);
  const [journalError, setJournalError] = useState('');
  const [confirmingTx, setConfirmingTx] = useState<Transaction | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const [report, setReport] = useState<ComparativeReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editingCell, setEditingCell] = useState<{
    monthKey: string;
    categoryId: string;
  } | null>(null);
  const [draftPlanned, setDraftPlanned] = useState('');
  const [savingCell, setSavingCell] = useState(false);

  const fetchReport = useCallback(
    async (start: string, end: string, silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const res = await apiFetch(
          `/api/reports/comparative?startMonth=${encodeURIComponent(start)}&endMonth=${encodeURIComponent(end)}`
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Erreur serveur (${res.status})`);
        }
        const payload = (await res.json()) as ComparativeReportPayload;
        setReport(payload);
        if (payload.startMonth !== start) setStartMonth(payload.startMonth);
        if (payload.endMonth !== end) setEndMonth(payload.endMonth);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Impossible de charger les données du rapport.'
        );
      } finally {
        setLoading(false);
      }
    },
    [apiFetch]
  );

  const fetchJournal = useCallback(
    async (start: string, end: string, silent = false) => {
      if (!silent) setJournalLoading(true);
      setJournalError('');
      try {
        const res = await apiFetch(
          `/api/reports/journal?startMonth=${encodeURIComponent(start)}&endMonth=${encodeURIComponent(end)}`
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `Erreur serveur (${res.status})`);
        }
        const payload = (await res.json()) as ReportJournalPayload;
        setJournal(payload);
        if (payload.startMonth !== start) setStartMonth(payload.startMonth);
        if (payload.endMonth !== end) setEndMonth(payload.endMonth);
      } catch (err) {
        setJournalError(
          err instanceof Error
            ? err.message
            : 'Impossible de charger le journal des opérations.'
        );
      } finally {
        setJournalLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    if (activeTab === 'journal') {
      fetchJournal(startMonth, endMonth, false);
    } else {
      fetchReport(startMonth, endMonth, false);
    }
  }, [activeTab, startMonth, endMonth, refreshTrigger, fetchReport, fetchJournal]);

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

  useEffect(() => {
    const nextEnd = clampMonthToBounds(endMonth, minMonth, maxMonth);
    const nextStart = clampMonthToBounds(startMonth, minMonth, nextEnd);
    if (nextEnd !== endMonth) setEndMonth(nextEnd);
    if (nextStart !== startMonth) setStartMonth(nextStart);
  }, [minMonth, maxMonth, startMonth, endMonth]);

  function applyPresetMonths(count: number) {
    const nextEnd = clampMonthToBounds(currentMonthKey, minMonth, maxMonth);
    const nextStart = clampMonthToBounds(shiftMonth(nextEnd, -(count - 1)), minMonth, nextEnd);
    setStartMonth(nextStart);
    setEndMonth(nextEnd);
  }

  function applyCalendarYear() {
    const year = clampMonthToBounds(currentMonthKey, minMonth, maxMonth).slice(0, 4);
    const nextStart = clampMonthToBounds(`${year}-01`, minMonth, maxMonth);
    const nextEnd = clampMonthToBounds(`${year}-12`, nextStart, maxMonth);
    setStartMonth(nextStart);
    setEndMonth(nextEnd);
  }

  const activePreset = useMemo(() => {
    const clampedCurrent = clampMonthToBounds(currentMonthKey, minMonth, maxMonth);
    const year = clampedCurrent.slice(0, 4);
    const yearStart = clampMonthToBounds(`${year}-01`, minMonth, maxMonth);
    const yearEnd = clampMonthToBounds(`${year}-12`, yearStart, maxMonth);
    if (startMonth === yearStart && endMonth === yearEnd) return 'year';
    if (endMonth === clampedCurrent) {
      if (
        startMonth === clampMonthToBounds(shiftMonth(clampedCurrent, -2), minMonth, clampedCurrent)
      ) {
        return '3m';
      }
      if (
        startMonth === clampMonthToBounds(shiftMonth(clampedCurrent, -5), minMonth, clampedCurrent)
      ) {
        return '6m';
      }
      if (
        startMonth === clampMonthToBounds(shiftMonth(clampedCurrent, -11), minMonth, clampedCurrent)
      ) {
        return '12m';
      }
    }
    return 'custom';
  }, [startMonth, endMonth, currentMonthKey, minMonth, maxMonth]);

  const yearGroups = useMemo(() => {
    if (!report) return [];
    const groups: Array<{ year: string; months: string[] }> = [];
    for (const mk of report.months) {
      const y = mk.slice(0, 4);
      const last = groups[groups.length - 1];
      if (last && last.year === y) {
        last.months.push(mk);
      } else {
        groups.push({ year: y, months: [mk] });
      }
    }
    return groups;
  }, [report]);

  const visibleRows = useMemo(() => {
    if (!report) {
      return {
        incomeRows: [] as ComparativeReportRow[],
        expenseRows: [] as ComparativeReportRow[],
      };
    }
    const q = search.trim().toLowerCase();

    const matches = (row: ComparativeReportRow) => {
      if (q && !row.category.name.toLowerCase().includes(q)) return false;
      if (hideZeroRows) {
        const hasAnyValue = report.months.some((mk) => {
          const c = row.cells[mk];
          return c && (Math.abs(c.planned) >= 0.005 || Math.abs(c.actual) >= 0.005);
        });
        if (!hasAnyValue) return false;
      }
      return true;
    };

    const incomeRows =
      typeFilter === 'expense'
        ? []
        : report.rows.filter((r) => r.category.type === 'income' && matches(r));
    const expenseRows =
      typeFilter === 'income'
        ? []
        : report.rows.filter((r) => r.category.type === 'expense' && matches(r));

    return { incomeRows, expenseRows };
  }, [report, search, hideZeroRows, typeFilter]);

  const isSearchFiltered = search.trim().length > 0;

  const computedTotals = useMemo(() => {
    if (!report) return null;

    if (!isSearchFiltered) {
      return {
        byMonth: new Map(report.monthTotals.map((m) => [m.month_key, m])),
        period: report.periodTotals,
      };
    }

    const byMonth = new Map<
      string,
      {
        month_key: string;
        incomePlanned: number;
        incomeActual: number;
        expensePlanned: number;
        expenseActual: number;
        netPlanned: number;
        netActual: number;
      }
    >();

    let pIncPlanned = 0;
    let pIncActual = 0;
    let pExpPlanned = 0;
    let pExpActual = 0;

    for (const mk of report.months) {
      let incP = 0;
      let incA = 0;
      let expP = 0;
      let expA = 0;

      for (const r of visibleRows.incomeRows) {
        const c = r.cells[mk];
        if (c) {
          incP += Math.round(c.planned * 100);
          incA += Math.round(c.actual * 100);
        }
      }
      for (const r of visibleRows.expenseRows) {
        const c = r.cells[mk];
        if (c) {
          expP += Math.round(c.planned * 100);
          expA += Math.round(c.actual * 100);
        }
      }

      pIncPlanned += incP;
      pIncActual += incA;
      pExpPlanned += expP;
      pExpActual += expA;

      byMonth.set(mk, {
        month_key: mk,
        incomePlanned: incP / 100,
        incomeActual: incA / 100,
        expensePlanned: expP / 100,
        expenseActual: expA / 100,
        netPlanned: (incP - expP) / 100,
        netActual: (incA - expA) / 100,
      });
    }

    return {
      byMonth,
      period: {
        incomePlanned: pIncPlanned / 100,
        incomeActual: pIncActual / 100,
        expensePlanned: pExpPlanned / 100,
        expenseActual: pExpActual / 100,
        netPlanned: (pIncPlanned - pExpPlanned) / 100,
        netActual: (pIncActual - pExpActual) / 100,
      },
    };
  }, [report, isSearchFiltered, visibleRows]);

  const realCurrentMonthKey = getCurrentMonthKeyClient();

  // Synthèse rows computation (exact integer-cent math)
  const summaryRows = useMemo(() => {
    if (!report) return [];
    const parsedOpening = Number(openingBalanceInput.replace(',', '.'));
    const openingCents = Number.isFinite(parsedOpening) ? Math.round(parsedOpening * 100) : 0;

    let prevSoldeRealCents = openingCents;
    let prevSoldePlannedCents = openingCents;

    return report.monthTotals.map((m, idx) => {
      const revPlannedCents = Math.round(m.incomePlanned * 100);
      const revRealCents = Math.round(m.incomeActual * 100);
      const revDiffCents = revRealCents - revPlannedCents;

      const chgPlannedCents = Math.round(m.expensePlanned * 100);
      const chgRealCents = Math.round(m.expenseActual * 100);
      const chgDiffCents = chgPlannedCents - chgRealCents;

      const bilanPlannedCents = revPlannedCents - chgPlannedCents;
      const bilanRealCents = revRealCents - chgRealCents;

      const isFutureMonth = m.month_key > realCurrentMonthKey;

      // 1. Mois en cours et antérieurs : Solde Prévu = Solde réel M-1 + (Revenu Prévu - Charge Prévu)
      // 2. Mois ultérieurs : Solde Prévu = Solde prévu M-1 + (Revenu Prévu - Charge Prévu)
      const baseForPlannedCents = isFutureMonth ? prevSoldePlannedCents : prevSoldeRealCents;
      const soldePlannedCents = baseForPlannedCents + bilanPlannedCents;

      // Dans les deux cas : Solde réel = Solde réel M-1 + (Revenu réel - Charge réel)
      const soldeRealCents = prevSoldeRealCents + bilanRealCents;

      prevSoldeRealCents = soldeRealCents;
      prevSoldePlannedCents = soldePlannedCents;

      const header = parseMonthHeader(m.month_key);
      const prevYear = idx > 0 ? report.monthTotals[idx - 1].month_key.slice(0, 4) : header.year;
      const isNewYear = idx > 0 && header.year !== prevYear;

      return {
        month_key: m.month_key,
        year: header.year,
        monthNameUpper: header.monthNameUpper,
        isNewYear,
        isFutureMonth,
        isCurrentMonth: m.month_key === realCurrentMonthKey,
        revPlanned: revPlannedCents / 100,
        revReal: revRealCents / 100,
        revDiff: revDiffCents / 100,
        chgPlanned: chgPlannedCents / 100,
        chgReal: chgRealCents / 100,
        chgDiff: chgDiffCents / 100,
        bilanPlanned: bilanPlannedCents / 100,
        bilanReal: bilanRealCents / 100,
        soldePlanned: soldePlannedCents / 100,
        soldeReal: soldeRealCents / 100,
      };
    });
  }, [report, openingBalanceInput, realCurrentMonthKey]);

  const paymentMethodOptions = useMemo(() => {
    const names = new Set<string>(paymentMethods.map((pm) => pm.name));
    if (journal) {
      for (const tx of journal.transactions) {
        if (tx.payment_method) names.add(tx.payment_method);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [paymentMethods, journal]);

  const categoryById = useMemo(
    () => new Map(categories.map((cat) => [cat.id, cat])),
    [categories]
  );

  const filteredJournal = useMemo(() => {
    if (!journal) return [];
    const q = journalSearch.trim().toLowerCase();
    return journal.transactions.filter((tx) => {
      if (journalTypeFilter !== 'all' && tx.type !== journalTypeFilter) return false;
      if (journalCategoryFilter !== 'all' && tx.category_id !== journalCategoryFilter) return false;
      if (journalPaymentMethodFilter !== 'all') {
        if (journalPaymentMethodFilter === '__none__') {
          if (tx.payment_method) return false;
        } else if (tx.payment_method !== journalPaymentMethodFilter) {
          return false;
        }
      }
      if (q) {
        const catName = categoryById.get(tx.category_id)?.name.toLowerCase() || '';
        const match =
          tx.label.toLowerCase().includes(q) ||
          (tx.payment_method || '').toLowerCase().includes(q) ||
          catName.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [
    journal,
    journalSearch,
    journalTypeFilter,
    journalCategoryFilter,
    journalPaymentMethodFilter,
    categoryById,
  ]);

  const journalSummary = useMemo(() => {
    let incomeCents = 0;
    let expenseCents = 0;
    let incomeCount = 0;
    let expenseCount = 0;
    for (const tx of filteredJournal) {
      const cents = Math.round(tx.amount * 100);
      if (tx.type === 'income') {
        incomeCents += cents;
        incomeCount += 1;
      } else {
        expenseCents += cents;
        expenseCount += 1;
      }
    }
    return {
      income: incomeCents / 100,
      expense: expenseCents / 100,
      net: (incomeCents - expenseCents) / 100,
      incomeCount,
      expenseCount,
    };
  }, [filteredJournal]);

  const hasActiveJournalFilters =
    journalSearch.trim().length > 0 ||
    journalTypeFilter !== 'all' ||
    journalCategoryFilter !== 'all' ||
    journalPaymentMethodFilter !== 'all';

  function resetJournalFilters() {
    setJournalSearch('');
    setJournalTypeFilter('all');
    setJournalCategoryFilter('all');
    setJournalPaymentMethodFilter('all');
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
      await onDeleteTransaction(targetId);
      setConfirmingTx(null);
      await fetchJournal(startMonth, endMonth, true);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Impossible de supprimer l'opération."
      );
    } finally {
      setDeletingId(null);
    }
  }

  function startEditPlanned(monthKey: string, categoryId: string, currentValue: number) {
    setEditingCell({ monthKey, categoryId });
    setDraftPlanned(String(currentValue));
  }

  async function commitEditPlanned() {
    if (!editingCell) return;
    const parsed = Math.max(0, Number(draftPlanned.replace(',', '.')) || 0);
    const rounded = Math.round(parsed * 100) / 100;
    setSavingCell(true);
    try {
      await onSaveBudgetForMonth(editingCell.monthKey, editingCell.categoryId, rounded);
      setEditingCell(null);
      await fetchReport(startMonth, endMonth, true);
    } finally {
      setSavingCell(false);
    }
  }

  function handleExportCsv() {
    if (activeTab === 'journal') {
      if (!journal || filteredJournal.length === 0) return;
      const headerRow = [
        'Date',
        'Mois',
        'Libellé',
        'Type',
        'Catégorie',
        'Mode de paiement',
        'Montant',
      ];
      const lines: string[] = [headerRow.map(escapeCsvField).join(';')];
      for (const tx of filteredJournal) {
        const cat = categoryById.get(tx.category_id);
        const signedAmount = tx.type === 'income' ? tx.amount : -tx.amount;
        lines.push(
          [
            tx.occurred_on,
            tx.month_key,
            tx.label,
            tx.type === 'income' ? 'Recette' : 'Dépense',
            cat?.name || 'Catégorie',
            tx.payment_method || 'Non précisé',
            formatCsvNumber(signedAmount),
          ]
            .map(escapeCsvField)
            .join(';')
        );
      }
      const csvContent = `\uFEFF${lines.join('\r\n')}`;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `rapport-journal-${journal.startMonth}-a-${journal.endMonth}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    if (!report) return;

    if (activeTab === 'summary') {
      const headerRow = [
        'Mois',
        'Année',
        'Revenu Prévu',
        'Revenu Réel',
        'Revenu Diff',
        'Charge Prévu',
        'Charge Réel',
        'Charge Diff',
        'Bilan Prévu',
        'Bilan Réel',
        'Solde Prévu',
        'Solde Réel',
      ];
      const lines: string[] = [headerRow.map(escapeCsvField).join(';')];
      for (const r of summaryRows) {
        lines.push(
          [
            r.monthNameUpper,
            r.year,
            formatCsvNumber(r.revPlanned),
            formatCsvNumber(r.revReal),
            formatCsvNumber(r.revDiff),
            formatCsvNumber(r.chgPlanned),
            formatCsvNumber(r.chgReal),
            formatCsvNumber(r.chgDiff),
            formatCsvNumber(r.bilanPlanned),
            formatCsvNumber(r.bilanReal),
            formatCsvNumber(r.soldePlanned),
            formatCsvNumber(r.soldeReal),
          ]
            .map(escapeCsvField)
            .join(';')
        );
      }
      const lastRow = summaryRows[summaryRows.length - 1];
      const revDiffPeriod = report.periodTotals.incomeActual - report.periodTotals.incomePlanned;
      const chgDiffPeriod = report.periodTotals.expensePlanned - report.periodTotals.expenseActual;
      lines.push(
        [
          'TOTAL PÉRIODE',
          '',
          formatCsvNumber(report.periodTotals.incomePlanned),
          formatCsvNumber(report.periodTotals.incomeActual),
          formatCsvNumber(revDiffPeriod),
          formatCsvNumber(report.periodTotals.expensePlanned),
          formatCsvNumber(report.periodTotals.expenseActual),
          formatCsvNumber(chgDiffPeriod),
          formatCsvNumber(report.periodTotals.netPlanned),
          formatCsvNumber(report.periodTotals.netActual),
          formatCsvNumber(lastRow ? lastRow.soldePlanned : 0),
          formatCsvNumber(lastRow ? lastRow.soldeReal : 0),
        ]
          .map(escapeCsvField)
          .join(';')
      );

      const csvContent = `\uFEFF${lines.join('\r\n')}`;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `rapport-synthese-${report.startMonth}-a-${report.endMonth}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    if (!computedTotals) return;

    const headerRow: string[] = ['Catégorie', 'Type'];
    for (const mk of report.months) {
      const info = parseMonthHeader(mk);
      headerRow.push(`${info.monthNameUpper} ${info.year} - Coût prévu`);
      headerRow.push(`${info.monthNameUpper} ${info.year} - Coût réel`);
    }
    headerRow.push('Total période - Prévu', 'Total période - Réel');

    const lines: string[] = [headerRow.map(escapeCsvField).join(';')];

    const appendRows = (rows: ComparativeReportRow[], typeLabel: string) => {
      for (const row of rows) {
        const cols: string[] = [row.category.name, typeLabel];
        for (const mk of report.months) {
          const cell = row.cells[mk] || { planned: 0, actual: 0 };
          cols.push(formatCsvNumber(cell.planned), formatCsvNumber(cell.actual));
        }
        cols.push(formatCsvNumber(row.totalPlanned), formatCsvNumber(row.totalActual));
        lines.push(cols.map(escapeCsvField).join(';'));
      }
    };

    if (visibleRows.incomeRows.length > 0) {
      appendRows(visibleRows.incomeRows, 'Recette');
      const totalIncCols: string[] = ['Total Recettes', 'Recette'];
      for (const mk of report.months) {
        const m = computedTotals.byMonth.get(mk);
        totalIncCols.push(
          formatCsvNumber(m?.incomePlanned || 0),
          formatCsvNumber(m?.incomeActual || 0)
        );
      }
      totalIncCols.push(
        formatCsvNumber(computedTotals.period.incomePlanned),
        formatCsvNumber(computedTotals.period.incomeActual)
      );
      lines.push(totalIncCols.map(escapeCsvField).join(';'));
    }

    if (visibleRows.expenseRows.length > 0) {
      appendRows(visibleRows.expenseRows, 'Dépense');
      const totalExpCols: string[] = ['Total Dépenses', 'Dépense'];
      for (const mk of report.months) {
        const m = computedTotals.byMonth.get(mk);
        totalExpCols.push(
          formatCsvNumber(m?.expensePlanned || 0),
          formatCsvNumber(m?.expenseActual || 0)
        );
      }
      totalExpCols.push(
        formatCsvNumber(computedTotals.period.expensePlanned),
        formatCsvNumber(computedTotals.period.expenseActual)
      );
      lines.push(totalExpCols.map(escapeCsvField).join(';'));
    }

    if (typeFilter === 'all') {
      const netCols: string[] = ['Solde net (Recettes - Dépenses)', 'Solde'];
      for (const mk of report.months) {
        const m = computedTotals.byMonth.get(mk);
        netCols.push(formatCsvNumber(m?.netPlanned || 0), formatCsvNumber(m?.netActual || 0));
      }
      netCols.push(
        formatCsvNumber(computedTotals.period.netPlanned),
        formatCsvNumber(computedTotals.period.netActual)
      );
      lines.push(netCols.map(escapeCsvField).join(';'));
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rapport-comparatif-${report.startMonth}-a-${report.endMonth}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const totalDisplayedRows = visibleRows.incomeRows.length + visibleRows.expenseRows.length;
  const periodExpenseDiff = report
    ? Math.round((report.periodTotals.expensePlanned - report.periodTotals.expenseActual) * 100) /
      100
    : 0;
  const periodIncomeDiff = report
    ? Math.round((report.periodTotals.incomeActual - report.periodTotals.incomePlanned) * 100) /
      100
    : 0;
  const lastSummaryRow = summaryRows[summaryRows.length - 1];
  const activeMonthsCount =
    activeTab === 'journal' ? journal?.months.length ?? 0 : report?.months.length ?? 0;
  const exportDisabled =
    activeTab === 'journal'
      ? !journal || filteredJournal.length === 0
      : !report ||
        (activeTab === 'comparative' ? totalDisplayedRows === 0 : summaryRows.length === 0);

  return (
    <div className="space-y-6">
      {/* Header + Sub-menu Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {activeTab === 'comparative'
              ? 'Tableau comparatif par catégorie'
              : activeTab === 'summary'
              ? 'Synthèse mensuelle Revenus, Charges & Solde'
              : 'Journal de toutes les opérations'}
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {activeTab === 'comparative'
              ? "Comparaison mensuelle entre montants prévus et montants réels par catégorie. Cliquez sur un coût prévu pour l'ajuster."
              : activeTab === 'summary'
              ? 'Vue synthétique mois par mois : revenus, charges, écarts (Diff), bilan mensuel et évolution du solde cumulé.'
              : "Consultez et filtrez l'ensemble de vos recettes et dépenses par période, catégorie et mode de paiement."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Sub-menu Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onTabChange('comparative')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'comparative'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Comparatif
            </button>
            <button
              type="button"
              onClick={() => onTabChange('summary')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'summary'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Synthèse
            </button>
            <button
              type="button"
              onClick={() => onTabChange('journal')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === 'journal'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Journal
            </button>
          </div>

          <button
            type="button"
            disabled={exportDisabled}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter CSV
          </button>
        </div>
      </div>

      {/* Period & Filter Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          {/* Quick Period Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1 whitespace-nowrap">
              Période :
            </span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => applyPresetMonths(3)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === '3m'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                3 mois
              </button>
              <button
                type="button"
                onClick={() => applyPresetMonths(6)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === '6m'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                6 mois
              </button>
              <button
                type="button"
                onClick={() => applyPresetMonths(12)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === '12m'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                12 mois
              </button>
              <button
                type="button"
                onClick={applyCalendarYear}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activePreset === 'year'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Année {currentMonthKey.slice(0, 4)}
              </button>
            </div>
          </div>

          {/* Custom Range Month Pickers */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span className="font-medium">Du</span>
              <MonthPickerTrigger
                monthKey={startMonth}
                minMonth={minMonth}
                maxMonth={maxMonth}
                onChangeMonth={(nextStart) => {
                  const clampedStart = clampMonthToBounds(nextStart, minMonth, maxMonth);
                  setStartMonth(clampedStart);
                  if (clampedStart > endMonth) {
                    setEndMonth(clampedStart);
                  }
                }}
                variant="field"
              />
            </div>
            <div className="inline-flex items-center gap-2 text-xs text-slate-600">
              <span className="font-medium">Au</span>
              <MonthPickerTrigger
                monthKey={endMonth}
                minMonth={minMonth}
                maxMonth={maxMonth}
                onChangeMonth={(nextEnd) => {
                  const clampedEnd = clampMonthToBounds(nextEnd, minMonth, maxMonth);
                  setEndMonth(clampedEnd);
                  if (clampedEnd < startMonth) {
                    setStartMonth(clampedEnd);
                  }
                }}
                variant="field"
              />
            </div>
            {activeMonthsCount > 0 && (
              <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {activeMonthsCount} mois affiché{activeMonthsCount > 1 ? 's' : ''}
              </span>
            )}
          </div>
        </div>

        {/* Secondary Bar: Tab-specific controls */}
        {activeTab === 'comparative' ? (
          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer par catégorie..."
                className="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['all', 'expense', 'income'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTypeFilter(t)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      typeFilter === t
                        ? t === 'income'
                          ? 'bg-white text-[#16A34A] shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t === 'all' ? 'Toutes' : t === 'expense' ? 'Dépenses' : 'Recettes'}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hideZeroRows}
                  onChange={(e) => setHideZeroRows(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                Masquer les lignes à 0 €
              </label>
            </div>
          </div>
        ) : activeTab === 'summary' ? (
          <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                <span className="font-medium whitespace-nowrap">Solde initial (€) :</span>
                <input
                  type="number"
                  step="0.01"
                  value={openingBalanceInput}
                  onChange={(e) => setOpeningBalanceInput(e.target.value)}
                  className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-slate-900"
                />
              </label>
              {report &&
                typeof report.priorRealBalance === 'number' &&
                Math.abs(report.priorRealBalance) >= 0.005 && (
                  <button
                    type="button"
                    onClick={() => setOpeningBalanceInput(report.priorRealBalance!.toFixed(2))}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Reprendre le solde antérieur ({formatEUR(report.priorRealBalance)})
                  </button>
                )}
              {openingBalanceInput !== '0' && openingBalanceInput !== '' && (
                <button
                  type="button"
                  onClick={() => setOpeningBalanceInput('0')}
                  className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  Remettre à 0 €
                </button>
              )}
            </div>

            <p className="text-xs text-slate-500">
              Référence mois en cours :{' '}
              <span className="font-medium text-slate-700">
                {formatMonthLabel(realCurrentMonthKey)}
              </span>{' '}
              · Solde prévu basé sur le solde réel M-1 jusqu&apos;au mois en cours, puis sur le
              solde prévu M-1 pour les mois ultérieurs.
            </p>
          </div>
        ) : (
          <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={journalSearch}
                onChange={(e) => setJournalSearch(e.target.value)}
                placeholder="Rechercher un libellé, une catégorie ou un mode de paiement..."
                className="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
              />
              {journalSearch && (
                <button
                  type="button"
                  onClick={() => setJournalSearch('')}
                  aria-label="Effacer la recherche"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors"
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
                    onClick={() => setJournalTypeFilter(t)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      journalTypeFilter === t
                        ? t === 'income'
                          ? 'bg-white text-[#16A34A] shadow-sm'
                          : 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t === 'all' ? 'Toutes' : t === 'expense' ? 'Dépenses' : 'Recettes'}
                  </button>
                ))}
              </div>

              <select
                value={journalCategoryFilter}
                onChange={(e) => setJournalCategoryFilter(e.target.value)}
                aria-label="Filtrer par catégorie"
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              >
                <option value="all">Toutes les catégories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type === 'income' ? 'Recette' : 'Dépense'})
                  </option>
                ))}
              </select>

              <select
                value={journalPaymentMethodFilter}
                onChange={(e) => setJournalPaymentMethodFilter(e.target.value)}
                aria-label="Filtrer par mode de paiement"
                className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-slate-900"
              >
                <option value="all">Tous les modes de paiement</option>
                <option value="__none__">Non précisé</option>
                {paymentMethodOptions.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>

              {hasActiveJournalFilters && (
                <button
                  type="button"
                  onClick={resetJournalFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Réinitialiser
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Period Summary Strip — 4 Columns */}
      {activeTab === 'journal' ? (
        journal && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Opérations affichées</span>
              <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {filteredJournal.length}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {hasActiveJournalFilters
                  ? `Sur ${journal.transactions.length} au total sur la période`
                  : `${formatMonthLabel(journal.startMonth)} – ${formatMonthLabel(journal.endMonth)}`}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Recettes (sélection)</span>
              <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#16A34A]">
                {formatEUR(journalSummary.income)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {journalSummary.incomeCount} opération{journalSummary.incomeCount > 1 ? 's' : ''}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Dépenses (sélection)</span>
              <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {formatEUR(journalSummary.expense)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {journalSummary.expenseCount} opération{journalSummary.expenseCount > 1 ? 's' : ''}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Solde net (sélection)</span>
              <p
                className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                  journalSummary.net >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {formatSignedEUR(journalSummary.net)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Recettes − Dépenses</p>
            </div>
          </div>
        )
      ) : (
        report && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Recettes réelles (période)</span>
              <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#16A34A]">
                {formatEUR(report.periodTotals.incomeActual)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                Prévu : {formatEUR(report.periodTotals.incomePlanned)} · Diff :{' '}
                <span className={periodIncomeDiff >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {formatSignedEUR(periodIncomeDiff)}
                </span>
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Charges réelles (période)</span>
              <p className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {formatEUR(report.periodTotals.expenseActual)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                Prévu : {formatEUR(report.periodTotals.expensePlanned)} · Diff :{' '}
                <span className={periodExpenseDiff >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'}>
                  {formatSignedEUR(periodExpenseDiff)}
                </span>
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">Bilan cumulé réel (période)</span>
              <p
                className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                  report.periodTotals.netActual >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                }`}
              >
                {formatSignedEUR(report.periodTotals.netActual)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                Bilan prévu : {formatEUR(report.periodTotals.netPlanned)}
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-xs text-slate-500">
                {activeTab === 'summary' ? 'Solde réel fin de période' : 'Écart global dépenses'}
              </span>
              {activeTab === 'summary' ? (
                <>
                  <p
                    className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                      (lastSummaryRow?.soldeReal ?? 0) >= 0 ? 'text-slate-900' : 'text-[#DC2626]'
                    }`}
                  >
                    {formatEUR(lastSummaryRow?.soldeReal ?? 0)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                    Solde prévu fin : {formatEUR(lastSummaryRow?.soldePlanned ?? 0)}
                  </p>
                </>
              ) : (
                <>
                  <p
                    className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
                      periodExpenseDiff >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                    }`}
                  >
                    {formatSignedEUR(periodExpenseDiff)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {periodExpenseDiff >= 0 ? 'Sous le budget prévu' : 'Dépassement cumulé'}
                  </p>
                </>
              )}
            </div>
          </div>
        )
      )}

      {/* Report Content Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {activeTab === 'journal' ? (
          /* ======================== SUB-MENU 3: JOURNAL ======================== */
          journalLoading && !journal ? (
            <div className="p-6 space-y-3 animate-pulse">
              <div className="h-10 bg-slate-100 rounded-lg" />
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-10 bg-slate-50 rounded" />
              ))}
            </div>
          ) : journalError ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm font-medium text-[#DC2626]">{journalError}</p>
              <button
                type="button"
                onClick={() => fetchJournal(startMonth, endMonth, false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Réessayer
              </button>
            </div>
          ) : !journal || filteredJournal.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-900">
                {journal && journal.transactions.length > 0
                  ? 'Aucune opération ne correspond à vos filtres'
                  : 'Aucune opération sur cette période'}
              </p>
              <p className="text-xs text-slate-500">
                {journal && journal.transactions.length > 0
                  ? 'Modifiez vos critères (catégorie, mode de paiement, type ou recherche) ou élargissez la période.'
                  : 'Ajustez les mois sélectionnés ou enregistrez vos opérations mensuelles.'}
              </p>
              {hasActiveJournalFilters && (
                <button
                  type="button"
                  onClick={resetJournalFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réinitialiser les filtres
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                    <th className="py-3 px-5">Date</th>
                    <th className="py-3 px-4">Libellé</th>
                    <th className="py-3 px-4">Catégorie</th>
                    <th className="py-3 px-4">Mode de paiement</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredJournal.map((tx) => {
                    const cat = categoryById.get(tx.category_id);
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
                              onClick={() => onEditTransaction(tx)}
                              className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              aria-label={`Modifier ${tx.label}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === tx.id}
                              onClick={() => {
                                setDeleteError('');
                                setConfirmingTx(tx);
                              }}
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
          )
        ) : loading && !report ? (
          <div className="p-6 space-y-3 animate-pulse">
            <div className="h-10 bg-slate-100 rounded-lg" />
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-9 bg-slate-50 rounded" />
            ))}
          </div>
        ) : error ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#DC2626]">{error}</p>
            <button
              type="button"
              onClick={() => fetchReport(startMonth, endMonth, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Réessayer
            </button>
          </div>
        ) : activeTab === 'summary' ? (
          /* ======================== SUB-MENU 2: SYNTHÈSE ======================== */
          !report || summaryRows.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-900">Aucune donnée sur cette période</p>
              <p className="text-xs text-slate-500">
                Ajustez les mois sélectionnés ou saisissez vos opérations mensuelles.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  {/* Tier 1: MOIS | REVENU | CHARGE | BILAN | SOLDE */}
                  <tr className="border-b border-slate-700 text-[11px] font-semibold tracking-wide text-white">
                    <th
                      rowSpan={2}
                      className="sticky left-0 z-30 bg-slate-900 px-4 py-3 text-left align-middle min-w-[148px] border-r border-slate-700 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.22)]"
                    >
                      MOIS
                    </th>
                    <th
                      colSpan={3}
                      className="px-3 py-2 text-center bg-slate-800 border-r border-slate-700 whitespace-nowrap"
                    >
                      REVENU
                    </th>
                    <th
                      colSpan={3}
                      className="px-3 py-2 text-center bg-slate-800 border-r border-slate-700 whitespace-nowrap"
                    >
                      CHARGE
                    </th>
                    <th
                      colSpan={2}
                      className="px-3 py-2 text-center bg-slate-800 border-r border-slate-700 whitespace-nowrap"
                    >
                      BILAN
                    </th>
                    <th
                      colSpan={2}
                      className="px-3 py-2 text-center bg-slate-800 whitespace-nowrap"
                    >
                      SOLDE
                    </th>
                  </tr>

                  {/* Tier 2: PREVU | REEL | DIFF ... */}
                  <tr className="border-b border-slate-200 bg-slate-100 text-[11px] font-semibold text-slate-700">
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[102px] border-r border-slate-200/70">
                      PRÉVU
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[102px] border-r border-slate-200/70">
                      RÉEL
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[106px] border-r border-slate-300">
                      DIFF
                    </th>

                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[102px] border-r border-slate-200/70">
                      PRÉVU
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[102px] border-r border-slate-200/70">
                      RÉEL
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[106px] border-r border-slate-300">
                      DIFF
                    </th>

                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[106px] border-r border-slate-200/70">
                      PRÉVU
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[106px] border-r border-slate-300">
                      RÉEL
                    </th>

                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[108px] border-r border-slate-200/70">
                      PRÉVU
                    </th>
                    <th className="px-3 py-2 text-right whitespace-nowrap min-w-[108px]">
                      RÉEL
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-200/80 text-xs">
                  {summaryRows.map((row) => (
                    <tr
                      key={row.month_key}
                      className={`hover:bg-slate-50/70 transition-colors h-[40px] ${
                        row.isNewYear ? 'border-t-2 border-t-slate-700' : ''
                      }`}
                    >
                      <td className="sticky left-0 z-10 bg-slate-100/95 px-4 py-2 font-semibold text-slate-800 border-r border-slate-300 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onNavigateToMonth(row.month_key)}
                          className="inline-flex items-baseline gap-1.5 hover:underline text-left"
                          title={`Ouvrir le journal de ${row.monthNameUpper} ${row.year}`}
                        >
                          <span>{row.monthNameUpper}</span>
                          <span className="text-[11px] font-mono font-normal text-slate-500">
                            {row.year}
                          </span>
                        </button>
                      </td>

                      {/* REVENU */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-700">
                        {formatEUR(row.revPlanned)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-900">
                        <button
                          type="button"
                          onClick={() => onNavigateToMonth(row.month_key)}
                          className="hover:underline"
                        >
                          {formatEUR(row.revReal)}
                        </button>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-300 font-medium ${
                          row.revDiff >= 0
                            ? 'bg-emerald-50/80 text-[#16A34A]'
                            : 'bg-red-50/85 text-[#DC2626]'
                        }`}
                      >
                        {formatSignedEUR(row.revDiff)}
                      </td>

                      {/* CHARGE */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-700">
                        {formatEUR(row.chgPlanned)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-900">
                        <button
                          type="button"
                          onClick={() => onNavigateToMonth(row.month_key)}
                          className="hover:underline"
                        >
                          {formatEUR(row.chgReal)}
                        </button>
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-300 font-medium ${
                          row.chgDiff >= 0
                            ? 'bg-emerald-50/80 text-[#16A34A]'
                            : 'bg-red-50/85 text-[#DC2626]'
                        }`}
                      >
                        {formatSignedEUR(row.chgDiff)}
                      </td>

                      {/* BILAN */}
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 font-medium ${
                          row.bilanPlanned >= 0
                            ? 'bg-emerald-50/80 text-[#16A34A]'
                            : 'bg-red-50/85 text-[#DC2626]'
                        }`}
                      >
                        {formatEUR(row.bilanPlanned)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-300 font-medium ${
                          row.bilanReal >= 0
                            ? 'bg-emerald-50/80 text-[#16A34A]'
                            : 'bg-red-50/85 text-[#DC2626]'
                        }`}
                      >
                        {formatEUR(row.bilanReal)}
                      </td>

                      {/* SOLDE */}
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 ${
                          row.soldePlanned < 0 ? 'text-[#DC2626] font-medium' : 'text-slate-900'
                        }`}
                      >
                        {formatEUR(row.soldePlanned)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                          row.soldeReal < 0 ? 'text-[#DC2626]' : 'text-slate-900'
                        }`}
                      >
                        {formatEUR(row.soldeReal)}
                      </td>
                    </tr>
                  ))}

                  {/* Total Période Footer Row */}
                  <tr className="bg-slate-900 text-white font-semibold border-t-2 border-slate-700">
                    <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 border-r border-slate-700 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.22)] whitespace-nowrap">
                      TOTAL PÉRIODE
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 text-slate-300">
                      {formatEUR(report.periodTotals.incomePlanned)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 text-white">
                      {formatEUR(report.periodTotals.incomeActual)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-700 ${
                        periodIncomeDiff >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedEUR(periodIncomeDiff)}
                    </td>

                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 text-slate-300">
                      {formatEUR(report.periodTotals.expensePlanned)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 text-white">
                      {formatEUR(report.periodTotals.expenseActual)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-700 ${
                        periodExpenseDiff >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatSignedEUR(periodExpenseDiff)}
                    </td>

                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 ${
                        report.periodTotals.netPlanned >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatEUR(report.periodTotals.netPlanned)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-700 ${
                        report.periodTotals.netActual >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatEUR(report.periodTotals.netActual)}
                    </td>

                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 ${
                        (lastSummaryRow?.soldePlanned ?? 0) >= 0 ? 'text-slate-200' : 'text-red-400'
                      }`}
                    >
                      {formatEUR(lastSummaryRow?.soldePlanned ?? 0)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        (lastSummaryRow?.soldeReal ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatEUR(lastSummaryRow?.soldeReal ?? 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )
        ) : !report || report.rows.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-900">Aucune catégorie configurée</p>
            <p className="text-xs text-slate-500">
              Créez vos catégories de recettes et de dépenses pour générer le tableau comparatif.
            </p>
            <button
              type="button"
              onClick={onNavigateToSettingsCategories}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
            >
              Gérer les catégories
            </button>
          </div>
        ) : totalDisplayedRows === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">
              Aucune catégorie ne correspond à vos filtres
            </p>
            <p className="text-xs text-slate-500">
              Modifiez votre recherche ou décochez « Masquer les lignes à 0 € ».
            </p>
          </div>
        ) : (
          /* ======================== SUB-MENU 1: COMPARATIF ======================== */
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                {/* Tier 1: Year grouping bar */}
                <tr className="border-b border-slate-200 text-[11px] font-semibold">
                  <th
                    rowSpan={3}
                    className="sticky left-0 z-30 bg-slate-900 text-white px-4 py-3 text-left align-bottom min-w-[200px] border-r border-slate-700 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.18)]"
                  >
                    Catégorie
                  </th>
                  {yearGroups.map((group, idx) => (
                    <th
                      key={group.year}
                      colSpan={group.months.length * 2}
                      className={`px-3 py-1.5 text-center border-r border-slate-200 tracking-wide ${
                        idx % 2 === 0
                          ? 'bg-sky-100/80 text-sky-950'
                          : 'bg-amber-100/80 text-amber-950'
                      }`}
                    >
                      {group.year}
                    </th>
                  ))}
                  <th
                    colSpan={2}
                    rowSpan={2}
                    className="px-3 py-2 text-center bg-slate-100 text-slate-900 border-l border-slate-200 whitespace-nowrap"
                  >
                    Total période
                  </th>
                </tr>

                {/* Tier 2: Month Name + Month Index */}
                <tr className="border-b border-slate-200">
                  {report.months.map((mk) => {
                    const info = parseMonthHeader(mk);
                    const groupIdx = yearGroups.findIndex((g) => g.year === info.year);
                    const isEvenGroup = groupIdx % 2 === 0;
                    return (
                      <th
                        key={mk}
                        colSpan={2}
                        className={`px-3 py-2 text-center border-r border-slate-200 whitespace-nowrap ${
                          isEvenGroup
                            ? 'bg-sky-50/70 text-slate-900'
                            : 'bg-amber-50/70 text-slate-900'
                        }`}
                      >
                        <div className="text-[11px] font-semibold tracking-wide">
                          {info.monthNameUpper}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 font-normal">
                          {info.monthNumber}
                        </div>
                      </th>
                    );
                  })}
                </tr>

                {/* Tier 3: Coût prévu | Coût réel sub-headers */}
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-600">
                  {report.months.map((mk) => (
                    <React.Fragment key={mk}>
                      <th className="px-3 py-2 text-right whitespace-nowrap min-w-[104px] border-r border-slate-100">
                        Coût prévu
                      </th>
                      <th className="px-3 py-2 text-right whitespace-nowrap min-w-[104px] border-r border-slate-200">
                        Coût réel
                      </th>
                    </React.Fragment>
                  ))}
                  <th className="px-3 py-2 text-right whitespace-nowrap min-w-[108px] bg-slate-100/70 border-l border-r border-slate-200">
                    Prévu
                  </th>
                  <th className="px-3 py-2 text-right whitespace-nowrap min-w-[108px] bg-slate-100/70">
                    Réel
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 text-xs">
                {/* Recettes Section */}
                {visibleRows.incomeRows.length > 0 && (
                  <>
                    {typeFilter === 'all' && (
                      <tr className="bg-emerald-50/40 border-b border-slate-200">
                        <td
                          colSpan={report.months.length * 2 + 3}
                          className="sticky left-0 px-4 py-1.5 text-[11px] font-semibold text-[#16A34A]"
                        >
                          Recettes
                        </td>
                      </tr>
                    )}

                    {visibleRows.incomeRows.map((row) => (
                      <CategoryReportRow
                        key={row.category.id}
                        row={row}
                        months={report.months}
                        editingCell={editingCell}
                        draftPlanned={draftPlanned}
                        savingCell={savingCell}
                        onDraftChange={setDraftPlanned}
                        onStartEdit={startEditPlanned}
                        onCommitEdit={commitEditPlanned}
                        onCancelEdit={() => setEditingCell(null)}
                        onNavigateActual={onNavigateToMonthCategory}
                      />
                    ))}

                    {/* Subtotal / Total Recettes */}
                    {computedTotals && (
                      <tr className="bg-emerald-50/50 border-t border-b border-slate-200 font-semibold text-slate-900">
                        <td className="sticky left-0 z-10 bg-emerald-50 px-4 py-2.5 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] whitespace-nowrap">
                          {isSearchFiltered ? 'Total Recettes (filtré)' : 'Total Recettes'}
                        </td>
                        {report.months.map((mk) => {
                          const m = computedTotals.byMonth.get(mk);
                          return (
                            <React.Fragment key={mk}>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-700">
                                {formatCellAmount(m?.incomePlanned || 0)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200 text-[#16A34A]">
                                {formatCellAmount(m?.incomeActual || 0)}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-emerald-100/50 border-l border-r border-slate-200 text-slate-800">
                          {formatCellAmount(computedTotals.period.incomePlanned)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-emerald-100/50 text-[#16A34A]">
                          {formatCellAmount(computedTotals.period.incomeActual)}
                        </td>
                      </tr>
                    )}
                  </>
                )}

                {/* Dépenses Section */}
                {visibleRows.expenseRows.length > 0 && (
                  <>
                    {typeFilter === 'all' && (
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <td
                          colSpan={report.months.length * 2 + 3}
                          className="sticky left-0 px-4 py-1.5 text-[11px] font-semibold text-slate-700"
                        >
                          Dépenses
                        </td>
                      </tr>
                    )}

                    {visibleRows.expenseRows.map((row) => (
                      <CategoryReportRow
                        key={row.category.id}
                        row={row}
                        months={report.months}
                        editingCell={editingCell}
                        draftPlanned={draftPlanned}
                        savingCell={savingCell}
                        onDraftChange={setDraftPlanned}
                        onStartEdit={startEditPlanned}
                        onCommitEdit={commitEditPlanned}
                        onCancelEdit={() => setEditingCell(null)}
                        onNavigateActual={onNavigateToMonthCategory}
                      />
                    ))}

                    {/* Subtotal / Total Dépenses */}
                    {computedTotals && (
                      <tr className="bg-slate-50 border-t border-b border-slate-200 font-semibold text-slate-900">
                        <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] whitespace-nowrap">
                          {isSearchFiltered ? 'Total Dépenses (filtré)' : 'Total Dépenses'}
                        </td>
                        {report.months.map((mk) => {
                          const m = computedTotals.byMonth.get(mk);
                          const expP = m?.expensePlanned || 0;
                          const expA = m?.expenseActual || 0;
                          const isOver = expP > 0 && expA > expP;
                          return (
                            <React.Fragment key={mk}>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200/70 text-slate-700">
                                {formatCellAmount(expP)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200 ${
                                  isOver ? 'text-[#DC2626]' : 'text-slate-900'
                                }`}
                              >
                                {formatCellAmount(expA)}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-slate-100 border-l border-r border-slate-200 text-slate-800">
                          {formatCellAmount(computedTotals.period.expensePlanned)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-slate-100 ${
                            computedTotals.period.expensePlanned > 0 &&
                            computedTotals.period.expenseActual >
                              computedTotals.period.expensePlanned
                              ? 'text-[#DC2626]'
                              : 'text-slate-900'
                          }`}
                        >
                          {formatCellAmount(computedTotals.period.expenseActual)}
                        </td>
                      </tr>
                    )}
                  </>
                )}

                {/* Grand Net Balance Row */}
                {typeFilter === 'all' && computedTotals && (
                  <tr className="bg-slate-900 text-white font-semibold">
                    <td className="sticky left-0 z-10 bg-slate-900 px-4 py-3 border-r border-slate-700 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.22)] whitespace-nowrap">
                      Solde net (Recettes − Dépenses)
                    </td>
                    {report.months.map((mk) => {
                      const m = computedTotals.byMonth.get(mk);
                      const netP = m?.netPlanned || 0;
                      const netA = m?.netActual || 0;
                      return (
                        <React.Fragment key={mk}>
                          <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-800 text-slate-300">
                            {formatEUR(netP)}
                          </td>
                          <td
                            className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-700 ${
                              netA >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {netA > 0 ? '+' : ''}
                            {formatEUR(netA)}
                          </td>
                        </React.Fragment>
                      );
                    })}
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap bg-slate-800 border-l border-r border-slate-700 text-slate-200">
                      {formatEUR(computedTotals.period.netPlanned)}
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap bg-slate-800 ${
                        computedTotals.period.netActual >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {computedTotals.period.netActual > 0 ? '+' : ''}
                      {formatEUR(computedTotals.period.netActual)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmingTx && (() => {
        const confirmingCat = categoryById.get(confirmingTx.category_id);
        const isDeleting = deletingId === confirmingTx.id;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-delete-tx-title"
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
                  <h3 id="report-delete-tx-title" className="text-base font-semibold text-slate-900">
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

interface CategoryReportRowProps {
  row: ComparativeReportRow;
  months: string[];
  editingCell: { monthKey: string; categoryId: string } | null;
  draftPlanned: string;
  savingCell: boolean;
  onDraftChange: (v: string) => void;
  onStartEdit: (monthKey: string, categoryId: string, currentValue: number) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onNavigateActual: (monthKey: string, categoryId: string) => void;
}

function CategoryReportRow({
  row,
  months,
  editingCell,
  draftPlanned,
  savingCell,
  onDraftChange,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onNavigateActual,
}: CategoryReportRowProps) {
  const isIncome = row.category.type === 'income';
  const totalOverBudget =
    !isIncome && row.totalPlanned > 0 && row.totalActual > row.totalPlanned;

  return (
    <tr className="hover:bg-slate-50/70 transition-colors h-[40px] group">
      <td className="sticky left-0 z-10 bg-white group-hover:bg-slate-50 px-4 py-2 border-r border-slate-200 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] whitespace-nowrap">
        <div className="flex items-center gap-2 min-w-0">
          <CategoryIcon
            iconKey={row.category.icon}
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: row.category.color }}
          />
          <span
            className="font-medium text-slate-900 truncate max-w-[170px]"
            title={row.category.name}
          >
            {row.category.name}
          </span>
        </div>
      </td>

      {months.map((mk) => {
        const cell = row.cells[mk] || { planned: 0, actual: 0, hasExplicitBudget: false };
        const isEditing =
          editingCell?.monthKey === mk && editingCell?.categoryId === row.category.id;
        const isOver = !isIncome && cell.planned > 0 && cell.actual > cell.planned;
        const hasActual = Math.abs(cell.actual) >= 0.005;

        return (
          <React.Fragment key={mk}>
            {/* Coût prévu cell (inline editable) */}
            <td className="px-2.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-100">
              {isEditing ? (
                <div className="inline-flex items-center gap-1 justify-end">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={draftPlanned}
                    onChange={(e) => onDraftChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onCommitEdit();
                      if (e.key === 'Escape') onCancelEdit();
                    }}
                    className="w-20 px-1.5 py-0.5 text-xs text-right font-mono tabular-nums border border-slate-900 rounded bg-white focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={onCommitEdit}
                    className="p-0.5 bg-slate-900 text-white rounded hover:bg-slate-800"
                    aria-label="Valider le montant prévu"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={savingCell}
                    onClick={onCancelEdit}
                    className="p-0.5 text-slate-500 hover:bg-slate-200 rounded"
                    aria-label="Annuler"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartEdit(mk, row.category.id, cell.planned)}
                  title={`Modifier le coût prévu (${row.category.name} · ${mk})`}
                  className={`inline-flex items-center gap-1 justify-end w-full px-1 py-0.5 rounded hover:bg-slate-100 transition-colors group/cell ${
                    Math.abs(cell.planned) < 0.005 ? 'text-slate-400' : 'text-slate-700'
                  }`}
                >
                  <Pencil className="w-2.5 h-2.5 text-slate-400 opacity-0 group-hover/cell:opacity-100 shrink-0" />
                  <span>{formatCellAmount(cell.planned)}</span>
                </button>
              )}
            </td>

            {/* Coût réel cell (clickable drill-down if non-zero) */}
            <td className="px-3 py-1.5 text-right font-mono tabular-nums whitespace-nowrap border-r border-slate-200">
              {hasActual ? (
                <button
                  type="button"
                  onClick={() => onNavigateActual(mk, row.category.id)}
                  title={
                    isOver
                      ? `Dépassement (${formatEUR(cell.actual - cell.planned)}). Cliquer pour voir les opérations.`
                      : `Voir les opérations de ${row.category.name} (${mk})`
                  }
                  className={`w-full text-right hover:underline font-medium ${
                    isIncome
                      ? 'text-[#16A34A]'
                      : isOver
                      ? 'text-[#DC2626]'
                      : 'text-slate-900'
                  }`}
                >
                  {formatEUR(cell.actual)}
                </button>
              ) : (
                <span className="text-slate-400">- €</span>
              )}
            </td>
          </React.Fragment>
        );
      })}

      {/* Period Row Totals */}
      <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap bg-slate-50/60 border-l border-r border-slate-200 text-slate-700 font-medium">
        {formatCellAmount(row.totalPlanned)}
      </td>
      <td
        className={`px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap bg-slate-50/60 font-semibold ${
          Math.abs(row.totalActual) < 0.005
            ? 'text-slate-400 font-normal'
            : isIncome
            ? 'text-[#16A34A]'
            : totalOverBudget
            ? 'text-[#DC2626]'
            : 'text-slate-900'
        }`}
      >
        {formatCellAmount(row.totalActual)}
      </td>
    </tr>
  );
}
