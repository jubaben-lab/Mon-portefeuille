export type TransactionType = 'expense' | 'income';

export interface AuthUser {
  id: string;
  email: string;
  full_name?: string;
  phone?: string;
  city?: string;
  avatar_url?: string;
  mode: 'supabase' | 'local';
}

export interface Category {
  id: string;
  name: string;
  type: TransactionType;
  color: string;
  icon: string;
  default_budget: number;
  created_at?: string;
}

export interface PaymentMethod {
  id: string;
  name: string;
  created_at?: string;
}

export interface MonthlyBudget {
  id: string;
  month_key: string; // YYYY-MM
  category_id: string;
  limit_amount: number;
  created_at?: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  month_key: string; // YYYY-MM
  occurred_on: string; // YYYY-MM-DD
  label: string;
  payment_method: string;
  category_id: string;
  recurring_rule_id: string | null;
  created_at?: string;
}

export interface RecurringRule {
  id: string;
  type: TransactionType;
  label: string;
  amount: number;
  category_id: string;
  day_of_month: number; // 1..28
  start_month: string; // YYYY-MM
  is_active: boolean;
  created_at?: string;
}

export interface BudgetAlert {
  id: string;
  month_key: string;
  category_id: string;
  category_name?: string;
  threshold: 80 | 100;
  spent_amount: number;
  limit_amount: number;
  is_read: boolean;
  created_at: string;
}

export interface MonthlyHistoryPoint {
  month_key: string;
  label: string;
  income: number;
  expense: number;
  net: number;
}

export interface StorageStatus {
  mode: 'supabase' | 'local_fallback';
  supabaseConfigured: boolean;
  supabaseConnected: boolean;
  tablesMissing: boolean;
  paymentMethodsTableMissing?: boolean;
  supabaseMessage: string;
}

export interface PeriodBounds {
  minMonth: string;
  maxMonth: string;
  earliestTransactionMonth: string | null;
  latestTransactionMonth: string | null;
}

export interface BootstrapPayload {
  monthKey: string;
  user: AuthUser;
  categories: Category[];
  paymentMethods: PaymentMethod[];
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  alerts: BudgetAlert[];
  newlyTriggeredAlerts: BudgetAlert[];
  history: MonthlyHistoryPoint[];
  storageStatus: StorageStatus;
  sqlSchema: string;
  periodBounds?: PeriodBounds;
}

export interface ComparativeReportCell {
  planned: number;
  actual: number;
  hasExplicitBudget: boolean;
}

export interface ComparativeReportRow {
  category: Category;
  cells: Record<string, ComparativeReportCell>;
  totalPlanned: number;
  totalActual: number;
}

export interface ComparativeReportMonthTotals {
  month_key: string;
  incomePlanned: number;
  incomeActual: number;
  expensePlanned: number;
  expenseActual: number;
  netPlanned: number;
  netActual: number;
}

export interface ComparativeReportPayload {
  startMonth: string;
  endMonth: string;
  months: string[];
  rows: ComparativeReportRow[];
  monthTotals: ComparativeReportMonthTotals[];
  priorRealBalance?: number;
  periodTotals: {
    incomePlanned: number;
    incomeActual: number;
    expensePlanned: number;
    expenseActual: number;
    netPlanned: number;
    netActual: number;
  };
}

export interface ReportJournalPayload {
  startMonth: string;
  endMonth: string;
  months: string[];
  transactions: Transaction[];
}

