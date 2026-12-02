import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AuthUser,
  BootstrapPayload,
  BudgetAlert,
  Category,
  ComparativeReportCell,
  ComparativeReportMonthTotals,
  ComparativeReportPayload,
  ComparativeReportRow,
  MonthlyBudget,
  MonthlyHistoryPoint,
  PaymentMethod,
  RecurringRule,
  ReportJournalPayload,
  StorageStatus,
  Transaction,
  TransactionType,
} from '../src/types.ts';
import { SUPABASE_SCHEMA_SQL } from './schema.ts';

interface LocalStoreData {
  categories: Category[];
  paymentMethods: PaymentMethod[];
  budgets: MonthlyBudget[];
  transactions: Transaction[];
  recurringRules: RecurringRule[];
  alerts: BudgetAlert[];
}

interface LocalAuthRecord {
  id: string;
  email: string;
  full_name: string;
  phone?: string;
  city?: string;
  avatar_url?: string;
  password_hash: string;
  token: string;
  reset_token?: string;
  reset_expires_at?: number;
}

export interface AuthContext {
  user: AuthUser;
  accessToken: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'budget-store.json');
const USERS_FILE = path.join(DATA_DIR, 'local-users.json');
const AVATARS_DIR = path.join(DATA_DIR, 'avatars');

const suppressedRecurringKeys = new Set<string>();

function cleanEnvValue(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export interface EnvDiagnostics {
  supabaseUrlPresent: boolean;
  supabaseUrlValidHttp: boolean;
  supabaseUrlLooksPostgres: boolean;
  serviceRoleKeyPresent: boolean;
  anonKeyPresent: boolean;
  viteSupabaseUrlPresent: boolean;
  viteSupabaseAnonKeyPresent: boolean;
  geminiApiKeyPresent: boolean;
  appUrlPresent: boolean;
}

export function getEnvDiagnostics(): EnvDiagnostics {
  const url = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey = cleanEnvValue(process.env.SUPABASE_ANON_KEY);
  const viteUrl = cleanEnvValue(process.env.VITE_SUPABASE_URL);
  const viteAnon = cleanEnvValue(process.env.VITE_SUPABASE_ANON_KEY);
  const gemini = cleanEnvValue(process.env.GEMINI_API_KEY);
  const appUrl = cleanEnvValue(process.env.APP_URL);

  return {
    supabaseUrlPresent: Boolean(cleanEnvValue(process.env.SUPABASE_URL)),
    supabaseUrlValidHttp: /^https?:\/\/.+/.test(url),
    supabaseUrlLooksPostgres: /^postgres(ql)?:\/\//i.test(url),
    serviceRoleKeyPresent: Boolean(serviceKey),
    anonKeyPresent: Boolean(anonKey),
    viteSupabaseUrlPresent: Boolean(viteUrl),
    viteSupabaseAnonKeyPresent: Boolean(viteAnon),
    geminiApiKeyPresent: Boolean(gemini),
    appUrlPresent: Boolean(appUrl),
  };
}

function getSupabaseCredentials(): { url: string; key: string } | null {
  const url = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const key = cleanEnvValue(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY
  );
  if (!url || !key) return null;
  if (!/^https?:\/\/.+/.test(url)) return null;
  return { url, key };
}

function createSupabaseBaseClient(): SupabaseClient | null {
  const creds = getSupabaseCredentials();
  if (!creds) return null;
  try {
    return createClient(creds.url, creds.key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch {
    return null;
  }
}

function createSupabaseUserClient(accessToken: string): SupabaseClient | null {
  const creds = getSupabaseCredentials();
  if (!creds) return null;
  try {
    return createClient(creds.url, creds.key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  } catch {
    return null;
  }
}

function createSupabaseAdminClient(): SupabaseClient | null {
  const url = cleanEnvValue(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !serviceKey || !/^https?:\/\/.+/.test(url)) return null;
  try {
    return createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch {
    return null;
  }
}

function mapSupabaseUser(u: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}): AuthUser {
  const meta = u.user_metadata || {};
  return {
    id: u.id,
    email: u.email || '',
    full_name:
      typeof meta.full_name === 'string' && meta.full_name.trim()
        ? meta.full_name
        : undefined,
    phone:
      typeof meta.phone === 'string' && meta.phone.trim() ? meta.phone : undefined,
    city: typeof meta.city === 'string' && meta.city.trim() ? meta.city : undefined,
    avatar_url:
      typeof meta.avatar_url === 'string' && meta.avatar_url.trim()
        ? meta.avatar_url
        : undefined,
    mode: 'supabase',
  };
}

function sanitizeAvatarUserId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9_-]/g, '');
}

function parseImageDataUrl(dataUrl: string): {
  buffer: Buffer;
  contentType: string;
  ext: 'jpg' | 'png' | 'webp';
} {
  const match = dataUrl.trim().match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    throw new Error("Format d'image invalide. Utilisez PNG, JPG ou WebP.");
  }
  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext: 'jpg' | 'png' | 'webp' =
    contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    throw new Error("L'image est trop volumineuse (2 Mo maximum).");
  }
  return { buffer, contentType, ext };
}

function removeLocalAvatarFiles(userId: string): void {
  const safeId = sanitizeAvatarUserId(userId);
  if (!safeId || !fs.existsSync(AVATARS_DIR)) return;
  for (const ext of ['jpg', 'png', 'webp']) {
    const filePath = path.join(AVATARS_DIR, `${safeId}.${ext}`);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function readLocalAvatarFile(userId: string): {
  buffer: Buffer;
  contentType: string;
} | null {
  const safeId = sanitizeAvatarUserId(userId);
  if (!safeId || !fs.existsSync(AVATARS_DIR)) return null;
  const candidates: Array<{ ext: string; contentType: string }> = [
    { ext: 'jpg', contentType: 'image/jpeg' },
    { ext: 'png', contentType: 'image/png' },
    { ext: 'webp', contentType: 'image/webp' },
  ];
  for (const c of candidates) {
    const filePath = path.join(AVATARS_DIR, `${safeId}.${c.ext}`);
    if (fs.existsSync(filePath)) {
      return {
        buffer: fs.readFileSync(filePath),
        contentType: c.contentType,
      };
    }
  }
  return null;
}

async function saveAvatarImage(userId: string, dataUrl: string): Promise<string> {
  const { buffer, contentType, ext } = parseImageDataUrl(dataUrl);
  const version = Date.now();
  const adminClient = createSupabaseAdminClient();

  if (adminClient) {
    try {
      const { data: bucket } = await adminClient.storage.getBucket('avatars');
      if (!bucket) {
        await adminClient.storage.createBucket('avatars', {
          public: true,
          fileSizeLimit: 2 * 1024 * 1024,
        });
      }
      const objectPath = `${sanitizeAvatarUserId(userId)}/avatar.${ext}`;
      const { error: uploadErr } = await adminClient.storage
        .from('avatars')
        .upload(objectPath, buffer, {
          upsert: true,
          contentType,
          cacheControl: '3600',
        });
      if (!uploadErr) {
        const { data: pub } = adminClient.storage.from('avatars').getPublicUrl(objectPath);
        if (pub?.publicUrl) {
          return `${pub.publicUrl}?v=${version}`;
        }
      }
    } catch {
      // Fallback to local avatar endpoint if Storage bucket is unavailable
    }
  }

  if (!fs.existsSync(AVATARS_DIR)) {
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
  }
  const safeId = sanitizeAvatarUserId(userId);
  removeLocalAvatarFiles(safeId);
  fs.writeFileSync(path.join(AVATARS_DIR, `${safeId}.${ext}`), buffer);
  return `/api/account/avatar/${safeId}?v=${version}`;
}

async function deleteAvatarImage(userId: string): Promise<void> {
  removeLocalAvatarFiles(userId);
  const adminClient = createSupabaseAdminClient();
  if (adminClient) {
    try {
      const safeId = sanitizeAvatarUserId(userId);
      await adminClient.storage
        .from('avatars')
        .remove([`${safeId}/avatar.jpg`, `${safeId}/avatar.png`, `${safeId}/avatar.webp`]);
    } catch {
      // Ignore storage deletion errors
    }
  }
}

async function ensureCompactSupabaseAvatar(
  rawUser: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  },
  accessToken?: string
): Promise<{ user: AuthUser; migrated: boolean }> {
  const meta = { ...(rawUser.user_metadata || {}) };
  const rawAvatar = typeof meta.avatar_url === 'string' ? meta.avatar_url.trim() : '';
  if (!rawAvatar || (!rawAvatar.startsWith('data:image/') && rawAvatar.length <= 512)) {
    return { user: mapSupabaseUser(rawUser), migrated: false };
  }

  let shortUrl = '';
  if (rawAvatar.startsWith('data:image/')) {
    try {
      shortUrl = await saveAvatarImage(rawUser.id, rawAvatar);
    } catch {
      shortUrl = '';
    }
  }

  const nextMeta = { ...meta, avatar_url: shortUrl };
  const adminClient = createSupabaseAdminClient();
  let updated = false;
  if (adminClient) {
    const { error } = await adminClient.auth.admin.updateUserById(rawUser.id, {
      user_metadata: nextMeta,
    });
    updated = !error;
  } else {
    const creds = getSupabaseCredentials();
    if (creds && accessToken) {
      const resp = await fetch(`${creds.url}/auth/v1/user`, {
        method: 'PUT',
        headers: {
          apikey: creds.key,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ data: nextMeta }),
      });
      updated = resp.ok;
    }
  }

  return {
    user: mapSupabaseUser({
      ...rawUser,
      user_metadata: nextMeta,
    }),
    migrated: updated,
  };
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatShortFrenchMonth(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1, 1);
  return new Intl.DateTimeFormat('fr-FR', { month: 'short' }).format(d);
}

function clampDayForMonth(monthKey: string, day: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const lastDay = new Date(year, month, 0).getDate();
  const safeDay = Math.min(Math.max(1, day), lastDay);
  return `${monthKey}-${String(safeDay).padStart(2, '0')}`;
}

export function getDefaultFrenchCategories(): Omit<Category, 'id' | 'created_at'>[] {
  return [
    { name: 'Logement & Charges', type: 'expense', color: '#1E293B', icon: 'Home', default_budget: 980 },
    { name: 'Alimentation', type: 'expense', color: '#0F766E', icon: 'Utensils', default_budget: 450 },
    { name: 'Transports', type: 'expense', color: '#1D4ED8', icon: 'Car', default_budget: 180 },
    { name: 'Loisirs & Culture', type: 'expense', color: '#7C3AED', icon: 'Coffee', default_budget: 200 },
    { name: 'Santé & Bien-être', type: 'expense', color: '#BE123C', icon: 'HeartPulse', default_budget: 120 },
    { name: 'Abonnements & Telecom', type: 'expense', color: '#475569', icon: 'Smartphone', default_budget: 95 },
    { name: 'Salaire Principal', type: 'income', color: '#16A34A', icon: 'Briefcase', default_budget: 2850 },
    { name: 'Revenus Complémentaires', type: 'income', color: '#059669', icon: 'TrendingUp', default_budget: 300 },
  ];
}

export function getDefaultFrenchPaymentMethods(): { name: string }[] {
  return [
    { name: 'Carte bancaire' },
    { name: 'Virement bancaire' },
    { name: 'Prélèvement automatique' },
    { name: 'Espèces' },
    { name: 'Chèque' },
    { name: 'Paiement mobile' },
  ];
}

function createSeedLocalData(): LocalStoreData {
  const currentMonth = getCurrentMonthKey();
  const mMinus1 = shiftMonthKey(currentMonth, -1);
  const mMinus2 = shiftMonthKey(currentMonth, -2);
  const mMinus3 = shiftMonthKey(currentMonth, -3);
  const mMinus4 = shiftMonthKey(currentMonth, -4);
  const mMinus5 = shiftMonthKey(currentMonth, -5);

  const cats: Category[] = getDefaultFrenchCategories().map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  }));

  const paymentMethods: PaymentMethod[] = getDefaultFrenchPaymentMethods().map((pm) => ({
    ...pm,
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
  }));

  const byName = (name: string) => cats.find((c) => c.name === name)!;

  const budgets: MonthlyBudget[] = [];
  for (const mk of [mMinus5, mMinus4, mMinus3, mMinus2, mMinus1, currentMonth]) {
    for (const c of cats) {
      budgets.push({
        id: crypto.randomUUID(),
        month_key: mk,
        category_id: c.id,
        limit_amount: c.default_budget,
        created_at: new Date().toISOString(),
      });
    }
  }

  const recurringRules: RecurringRule[] = [
    {
      id: crypto.randomUUID(),
      type: 'income',
      label: 'Salaire mensuel net',
      amount: 2850,
      category_id: byName('Salaire Principal').id,
      day_of_month: 2,
      start_month: mMinus5,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      label: 'Loyer appartement',
      amount: 860,
      category_id: byName('Logement & Charges').id,
      day_of_month: 5,
      start_month: mMinus5,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      label: 'Fibre & Forfait mobile',
      amount: 49,
      category_id: byName('Abonnements & Telecom').id,
      day_of_month: 10,
      start_month: mMinus5,
      is_active: true,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      label: 'Passe transport mensuel',
      amount: 86,
      category_id: byName('Transports').id,
      day_of_month: 3,
      start_month: mMinus5,
      is_active: true,
      created_at: new Date().toISOString(),
    },
  ];

  const transactions: Transaction[] = [];
  const pastMonths = [mMinus5, mMinus4, mMinus3, mMinus2, mMinus1];
  const variations = [
    { food: 390, leisure: 155, health: 45, extraIncome: 220 },
    { food: 425, leisure: 185, health: 90, extraIncome: 0 },
    { food: 410, leisure: 140, health: 35, extraIncome: 350 },
    { food: 465, leisure: 210, health: 60, extraIncome: 150 },
    { food: 430, leisure: 170, health: 55, extraIncome: 280 },
  ];

  pastMonths.forEach((mk, idx) => {
    const v = variations[idx];
    for (const r of recurringRules) {
      transactions.push({
        id: crypto.randomUUID(),
        type: r.type,
        amount: r.amount,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, r.day_of_month),
        label: r.label,
        payment_method: r.type === 'income' ? 'Virement bancaire' : 'Prélèvement automatique',
        category_id: r.category_id,
        recurring_rule_id: r.id,
        created_at: new Date().toISOString(),
      });
    }
    transactions.push(
      {
        id: crypto.randomUUID(),
        type: 'expense',
        amount: 95,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, 14),
        label: 'Électricité & Eau',
        payment_method: 'Prélèvement automatique',
        category_id: byName('Logement & Charges').id,
        recurring_rule_id: null,
        created_at: new Date().toISOString(),
      },
      {
        id: crypto.randomUUID(),
        type: 'expense',
        amount: v.food,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, 16),
        label: 'Courses alimentaires',
        payment_method: 'Carte bancaire',
        category_id: byName('Alimentation').id,
        recurring_rule_id: null,
        created_at: new Date().toISOString(),
      },
      {
        id: crypto.randomUUID(),
        type: 'expense',
        amount: v.leisure,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, 21),
        label: 'Sorties & Librairie',
        payment_method: 'Carte bancaire',
        category_id: byName('Loisirs & Culture').id,
        recurring_rule_id: null,
        created_at: new Date().toISOString(),
      },
      {
        id: crypto.randomUUID(),
        type: 'expense',
        amount: v.health,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, 18),
        label: 'Pharmacie',
        payment_method: 'Espèces',
        category_id: byName('Santé & Bien-être').id,
        recurring_rule_id: null,
        created_at: new Date().toISOString(),
      }
    );
    if (v.extraIncome > 0) {
      transactions.push({
        id: crypto.randomUUID(),
        type: 'income',
        amount: v.extraIncome,
        month_key: mk,
        occurred_on: clampDayForMonth(mk, 24),
        label: 'Mission conseil',
        payment_method: 'Virement bancaire',
        category_id: byName('Revenus Complémentaires').id,
        recurring_rule_id: null,
        created_at: new Date().toISOString(),
      });
    }
  });

  for (const r of recurringRules) {
    transactions.push({
      id: crypto.randomUUID(),
      type: r.type,
      amount: r.amount,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, r.day_of_month),
      label: r.label,
      payment_method: r.type === 'income' ? 'Virement bancaire' : 'Prélèvement automatique',
      category_id: r.category_id,
      recurring_rule_id: r.id,
      created_at: new Date().toISOString(),
    });
  }

  transactions.push(
    {
      id: crypto.randomUUID(),
      type: 'expense',
      amount: 92,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 7),
      label: 'Électricité mensuelle',
      payment_method: 'Prélèvement automatique',
      category_id: byName('Logement & Charges').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      amount: 215,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 6),
      label: 'Supermarché de la semaine',
      payment_method: 'Carte bancaire',
      category_id: byName('Alimentation').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      amount: 168,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 11),
      label: 'Marché & boulangerie',
      payment_method: 'Espèces',
      category_id: byName('Alimentation').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      amount: 64,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 9),
      label: 'Cinéma & dîner',
      payment_method: 'Paiement mobile',
      category_id: byName('Loisirs & Culture').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'expense',
      amount: 34,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 8),
      label: 'Billet train régional',
      payment_method: 'Carte bancaire',
      category_id: byName('Transports').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      type: 'income',
      amount: 320,
      month_key: currentMonth,
      occurred_on: clampDayForMonth(currentMonth, 12),
      label: 'Prestation freelance',
      payment_method: 'Virement bancaire',
      category_id: byName('Revenus Complémentaires').id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    }
  );

  return {
    categories: cats,
    paymentMethods,
    budgets,
    transactions,
    recurringRules,
    alerts: [],
  };
}

function readLocalStore(): LocalStoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const seed = createSeedLocalData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Omit<LocalStoreData, 'transactions'> & {
      transactions: Array<Transaction & { note?: string }>;
    };
    let migrated = false;
    if (!Array.isArray(parsed.paymentMethods)) {
      parsed.paymentMethods = getDefaultFrenchPaymentMethods().map((pm) => ({
        ...pm,
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
      }));
      migrated = true;
    }
    const normalizedTransactions: Transaction[] = Array.isArray(parsed.transactions)
      ? parsed.transactions.map((t) => {
          if (t.payment_method === undefined) {
            migrated = true;
            const legacy = typeof t.note === 'string' ? t.note : '';
            const { note: _legacyNote, ...rest } = t;
            return { ...rest, payment_method: legacy };
          }
          const { note: _legacyNote, ...rest } = t;
          return rest;
        })
      : [];
    const result: LocalStoreData = {
      categories: parsed.categories || [],
      paymentMethods: parsed.paymentMethods,
      budgets: parsed.budgets || [],
      transactions: normalizedTransactions,
      recurringRules: parsed.recurringRules || [],
      alerts: parsed.alerts || [],
    };
    if (migrated) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(result, null, 2), 'utf-8');
    }
    return result;
  } catch {
    const seed = createSeedLocalData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function writeLocalStore(data: LocalStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function readLocalUsers(): LocalAuthRecord[] {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(USERS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8')) as LocalAuthRecord[];
  } catch {
    return [];
  }
}

function writeLocalUsers(users: LocalAuthRecord[]): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf-8');
}

function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(password).digest('hex');
}

function translateSupabaseAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) {
    return 'Adresse e-mail ou mot de passe incorrect.';
  }
  if (m.includes('email not confirmed')) {
    return 'Veuillez confirmer votre adresse e-mail avant de vous connecter.';
  }
  if (m.includes('user already registered')) {
    return 'Un compte existe déjà avec cette adresse e-mail.';
  }
  if (m.includes('password should be at least')) {
    return 'Le mot de passe doit contenir au moins 6 caractères.';
  }
  if (m.includes('unable to validate email address')) {
    return 'Adresse e-mail invalide.';
  }
  return message;
}

export async function checkStorageStatus(accessToken?: string | null): Promise<{
  status: StorageStatus;
  supabase: SupabaseClient | null;
}> {
  const creds = getSupabaseCredentials();
  if (!creds) {
    const diag = getEnvDiagnostics();
    let msg =
      'Variables SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_ANON_KEY) absentes. Mode de repli local actif.';
    if (diag.supabaseUrlPresent && !diag.supabaseUrlValidHttp) {
      msg = diag.supabaseUrlLooksPostgres
        ? 'SUPABASE_URL contient une URI PostgreSQL (postgres://...). Remplacez-la par votre URL REST HTTPS Supabase (ex : https://votre-projet.supabase.co).'
        : 'SUPABASE_URL est invalide : elle doit commencer par https:// (ex : https://votre-projet.supabase.co).';
    } else if (diag.supabaseUrlPresent && !diag.serviceRoleKeyPresent && !diag.anonKeyPresent) {
      msg =
        'SUPABASE_URL est présente, mais SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_ANON_KEY) est manquante.';
    } else if (!diag.supabaseUrlPresent && (diag.serviceRoleKeyPresent || diag.anonKeyPresent)) {
      msg = 'Clé Supabase détectée, mais la variable SUPABASE_URL est manquante.';
    }
    return {
      supabase: null,
      status: {
        mode: 'local_fallback',
        supabaseConfigured: false,
        supabaseConnected: false,
        tablesMissing: false,
        supabaseMessage: msg,
      },
    };
  }

  const supabase = accessToken
    ? createSupabaseUserClient(accessToken)!
    : createSupabaseBaseClient()!;
  const { error } = await supabase.from('categories').select('id').limit(1);

  if (!error) {
    return {
      supabase,
      status: {
        mode: 'supabase',
        supabaseConfigured: true,
        supabaseConnected: true,
        tablesMissing: false,
        supabaseMessage: 'Connecté à votre base et authentification Supabase.',
      },
    };
  }

  const msg = error.message || '';
  const code = (error as { code?: string }).code || '';
  const missingTable =
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist');

  if (missingTable) {
    return {
      supabase: null,
      status: {
        mode: 'local_fallback',
        supabaseConfigured: true,
        supabaseConnected: true,
        tablesMissing: true,
        supabaseMessage:
          'Authentification Supabase active, mais les tables Mon portefeuille sont manquantes. Exécutez le script SQL ci-dessous dans votre SQL Editor Supabase.',
      },
    };
  }

  // If RLS blocks unauthenticated check before login, Supabase is still connected and configured
  if (code === '42501' || msg.toLowerCase().includes('row-level security')) {
    return {
      supabase,
      status: {
        mode: 'supabase',
        supabaseConfigured: true,
        supabaseConnected: true,
        tablesMissing: false,
        supabaseMessage: 'Connecté à votre base et authentification Supabase.',
      },
    };
  }

  return {
    supabase: null,
    status: {
      mode: 'local_fallback',
      supabaseConfigured: true,
      supabaseConnected: false,
      tablesMissing: false,
      supabaseMessage: `Erreur de connexion Supabase : ${msg}.`,
    },
  };
}

export async function verifyAuthHeader(authHeader?: string): Promise<AuthContext | null> {
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const baseSupabase = createSupabaseBaseClient();

  if (baseSupabase) {
    if (!token) return null;
    const { data, error } = await baseSupabase.auth.getUser(token);
    if (error || !data.user) return null;
    const { user } = await ensureCompactSupabaseAvatar(data.user, token);
    return {
      accessToken: token,
      user,
    };
  }

  // Local fallback auth
  if (!token) return null;
  const users = readLocalUsers();
  if (token === 'local-demo-token') {
    const demoProfile = users.find((u) => u.id === 'local-demo');
    return {
      accessToken: token,
      user: {
        id: 'local-demo',
        email: demoProfile?.email || 'demo@monportefeuille.fr',
        full_name: demoProfile?.full_name || 'Compte local',
        phone: demoProfile?.phone,
        city: demoProfile?.city,
        avatar_url: demoProfile?.avatar_url,
        mode: 'local',
      },
    };
  }
  const matched = users.find((u) => u.token === token);
  if (!matched) return null;
  return {
    accessToken: token,
    user: {
      id: matched.id,
      email: matched.email,
      full_name: matched.full_name,
      phone: matched.phone,
      city: matched.city,
      avatar_url: matched.avatar_url,
      mode: 'local',
    },
  };
}

export async function signInUser(input: {
  email: string;
  password: string;
}): Promise<{
  user: AuthUser;
  access_token: string;
  refresh_token?: string;
}> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  if (!email || !password) {
    throw new Error('Veuillez saisir votre e-mail et votre mot de passe.');
  }

  const supabase = createSupabaseBaseClient();
  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user || !data.session) {
      throw new Error(translateSupabaseAuthError(error?.message || 'Connexion refusée.'));
    }
    const { user, migrated } = await ensureCompactSupabaseAvatar(
      data.user,
      data.session.access_token
    );
    let session = data.session;
    if (migrated && session.refresh_token) {
      const { data: refreshed } = await supabase.auth.refreshSession({
        refresh_token: session.refresh_token,
      });
      if (refreshed.session) {
        session = refreshed.session;
      }
    }
    return {
      user,
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    };
  }

  // Local fallback sign-in
  const users = readLocalUsers();
  const found = users.find((u) => u.email === email && u.password_hash === hashPassword(password));
  if (!found) {
    throw new Error('Adresse e-mail ou mot de passe incorrect.');
  }
  return {
    user: {
      id: found.id,
      email: found.email,
      full_name: found.full_name,
      phone: found.phone,
      city: found.city,
      avatar_url: found.avatar_url,
      mode: 'local',
    },
    access_token: found.token,
  };
}

export async function signUpUser(input: {
  email: string;
  password: string;
  fullName?: string;
}): Promise<{
  user: AuthUser | null;
  access_token?: string;
  refresh_token?: string;
  needsEmailConfirmation: boolean;
  message?: string;
}> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const fullName = (input.fullName || '').trim();
  if (!email || password.length < 6) {
    throw new Error('Veuillez saisir un e-mail valide et un mot de passe de 6 caractères minimum.');
  }

  const supabase = createSupabaseBaseClient();
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName || email.split('@')[0] },
      },
    });
    if (error) {
      throw new Error(translateSupabaseAuthError(error.message));
    }
    if (data.session && data.user) {
      return {
        user: mapSupabaseUser(data.user),
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        needsEmailConfirmation: false,
      };
    }
    return {
      user: null,
      needsEmailConfirmation: true,
      message:
        'Compte créé avec succès ! Confirmez votre adresse via le lien reçu par e-mail, puis connectez-vous.',
    };
  }

  // Local fallback sign-up
  const users = readLocalUsers();
  if (users.some((u) => u.email === email)) {
    throw new Error('Un compte existe déjà avec cette adresse e-mail.');
  }
  const newUser: LocalAuthRecord = {
    id: crypto.randomUUID(),
    email,
    full_name: fullName || email.split('@')[0],
    password_hash: hashPassword(password),
    token: `local-user-${crypto.randomUUID()}`,
  };
  users.push(newUser);
  writeLocalUsers(users);
  return {
    user: {
      id: newUser.id,
      email: newUser.email,
      full_name: newUser.full_name,
      mode: 'local',
    },
    access_token: newUser.token,
    needsEmailConfirmation: false,
  };
}

export async function refreshSupabaseSession(refreshToken: string): Promise<{
  user: AuthUser;
  access_token: string;
  refresh_token?: string;
} | null> {
  const supabase = createSupabaseBaseClient();
  if (!supabase || !refreshToken) return null;
  const { data, error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session || !data.user) return null;
  const { user, migrated } = await ensureCompactSupabaseAvatar(
    data.user,
    data.session.access_token
  );
  let session = data.session;
  if (migrated && session.refresh_token) {
    const { data: reRefreshed } = await supabase.auth.refreshSession({
      refresh_token: session.refresh_token,
    });
    if (reRefreshed.session) {
      session = reRefreshed.session;
    }
  }
  return {
    user,
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  };
}

export async function requestPasswordReset(input: {
  email: string;
  redirectTo?: string;
}): Promise<{
  ok: true;
  mode: 'supabase' | 'local';
  message: string;
  localResetToken?: string;
  redirectUrlUsed?: string;
}> {
  const email = String(input.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('Veuillez saisir une adresse e-mail valide.');
  }

  const supabase = createSupabaseBaseClient();
  if (supabase) {
    const rawCandidate =
      input.redirectTo && /^https?:\/\/.+/.test(input.redirectTo)
        ? input.redirectTo
        : cleanEnvValue(process.env.APP_URL) || '';
    let safeRedirect: string | undefined;
    if (rawCandidate) {
      try {
        safeRedirect = new URL(rawCandidate).origin;
      } catch {
        safeRedirect = rawCandidate;
      }
    }
    const { error } = await supabase.auth.resetPasswordForEmail(
      email,
      safeRedirect ? { redirectTo: safeRedirect } : undefined
    );
    if (error) {
      throw new Error(translateSupabaseAuthError(error.message));
    }
    return {
      ok: true,
      mode: 'supabase',
      redirectUrlUsed: safeRedirect,
      message:
        'Un e-mail de confirmation pour modifier votre mot de passe a été envoyé à votre adresse. Cliquez sur le lien reçu pour confirmer votre nouveau mot de passe.',
    };
  }

  // Local fallback reset token
  const users = readLocalUsers();
  const idx = users.findIndex((u) => u.email === email);
  if (idx === -1) {
    throw new Error('Aucun compte local trouvé pour cette adresse e-mail.');
  }
  const resetToken = crypto.randomBytes(16).toString('hex');
  users[idx] = {
    ...users[idx],
    reset_token: resetToken,
    reset_expires_at: Date.now() + 15 * 60 * 1000,
  };
  writeLocalUsers(users);
  return {
    ok: true,
    mode: 'local',
    localResetToken: resetToken,
    message:
      'Code de confirmation généré en mode local. Saisissez maintenant votre nouveau mot de passe pour le confirmer.',
  };
}

export async function confirmPasswordReset(input: {
  access_token?: string;
  token_hash?: string;
  local_token?: string;
  new_password: string;
}): Promise<{ ok: true; message: string }> {
  const newPassword = String(input.new_password || '');
  if (newPassword.length < 6) {
    throw new Error('Le nouveau mot de passe doit contenir au moins 6 caractères.');
  }

  const creds = getSupabaseCredentials();
  const supabase = createSupabaseBaseClient();

  if (creds && supabase) {
    let tokenToUse = String(input.access_token || '').trim();
    if (!tokenToUse && input.token_hash) {
      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: String(input.token_hash).trim(),
        type: 'recovery',
      });
      if (error || !data.session?.access_token) {
        throw new Error(
          translateSupabaseAuthError(
            error?.message || 'Lien de confirmation expiré ou invalide.'
          )
        );
      }
      tokenToUse = data.session.access_token;
    }

    if (!tokenToUse) {
      throw new Error('Jeton de confirmation manquant ou expiré.');
    }

    const resp = await fetch(`${creds.url}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${tokenToUse}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: newPassword }),
    });
    const body = (await resp.json().catch(() => ({}))) as { msg?: string; message?: string; error_description?: string };
    if (!resp.ok) {
      throw new Error(
        translateSupabaseAuthError(
          body.msg || body.message || body.error_description || 'Impossible de confirmer le nouveau mot de passe.'
        )
      );
    }

    return {
      ok: true,
      message: 'Votre nouveau mot de passe est confirmé. Vous pouvez maintenant vous connecter.',
    };
  }

  // Local fallback confirm
  const localToken = String(input.local_token || '').trim();
  const users = readLocalUsers();
  const idx = users.findIndex(
    (u) =>
      u.reset_token === localToken &&
      typeof u.reset_expires_at === 'number' &&
      u.reset_expires_at > Date.now()
  );
  if (idx === -1) {
    throw new Error('Jeton de confirmation invalide ou expiré.');
  }
  users[idx] = {
    ...users[idx],
    password_hash: hashPassword(newPassword),
    reset_token: undefined,
    reset_expires_at: undefined,
  };
  writeLocalUsers(users);
  return {
    ok: true,
    message: 'Votre nouveau mot de passe est confirmé. Vous pouvez maintenant vous connecter.',
  };
}

export async function updateUserProfile(
  auth: AuthContext,
  input: {
    full_name?: string;
    email?: string;
    phone?: string;
    city?: string;
    avatar_url?: string;
  }
): Promise<{ user: AuthUser; emailConfirmationRequired?: boolean }> {
  const fullName = input.full_name !== undefined ? String(input.full_name).trim() : auth.user.full_name || '';
  const phone = input.phone !== undefined ? String(input.phone).trim() : auth.user.phone || '';
  const city = input.city !== undefined ? String(input.city).trim() : auth.user.city || '';
  const nextEmail = input.email !== undefined ? String(input.email).trim().toLowerCase() : auth.user.email;

  if (nextEmail && !nextEmail.includes('@')) {
    throw new Error('Adresse e-mail invalide.');
  }

  let avatarUrl = auth.user.avatar_url || '';
  if (input.avatar_url !== undefined) {
    const rawAvatar = String(input.avatar_url).trim();
    if (!rawAvatar) {
      await deleteAvatarImage(auth.user.id);
      avatarUrl = '';
    } else if (rawAvatar.startsWith('data:image/')) {
      avatarUrl = await saveAvatarImage(auth.user.id, rawAvatar);
    } else {
      avatarUrl = rawAvatar;
    }
  } else if (avatarUrl.startsWith('data:image/')) {
    avatarUrl = await saveAvatarImage(auth.user.id, avatarUrl);
  }

  const creds = getSupabaseCredentials();
  if (creds && auth.user.mode === 'supabase' && auth.accessToken) {
    const emailChanged = Boolean(nextEmail && nextEmail !== auth.user.email.toLowerCase());
    const payload: Record<string, unknown> = {
      data: {
        full_name: fullName,
        phone,
        city,
        avatar_url: avatarUrl,
      },
    };
    if (emailChanged) {
      payload.email = nextEmail;
    }

    const resp = await fetch(`${creds.url}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${auth.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      id?: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
      msg?: string;
      message?: string;
      error_description?: string;
    };
    if (!resp.ok) {
      throw new Error(
        translateSupabaseAuthError(
          body.msg || body.message || body.error_description || 'Impossible de mettre à jour le profil.'
        )
      );
    }

    const updatedUser = mapSupabaseUser({
      id: body.id || auth.user.id,
      email: body.email || auth.user.email,
      user_metadata: body.user_metadata || (payload.data as Record<string, unknown>),
    });

    return {
      user: updatedUser,
      emailConfirmationRequired: emailChanged,
    };
  }

  // Local fallback profile update
  const users = readLocalUsers();
  const idx = users.findIndex((u) => u.id === auth.user.id);
  if (idx >= 0) {
    users[idx] = {
      ...users[idx],
      email: nextEmail || users[idx].email,
      full_name: fullName,
      phone,
      city,
      avatar_url: avatarUrl,
    };
  } else if (auth.user.id === 'local-demo') {
    users.push({
      id: 'local-demo',
      email: nextEmail || 'demo@monportefeuille.fr',
      full_name: fullName || 'Compte local',
      phone,
      city,
      avatar_url: avatarUrl,
      password_hash: '',
      token: 'local-demo-token',
    });
  }
  writeLocalUsers(users);

  return {
    user: {
      id: auth.user.id,
      email: nextEmail || auth.user.email,
      full_name: fullName || undefined,
      phone: phone || undefined,
      city: city || undefined,
      avatar_url: avatarUrl || undefined,
      mode: 'local',
    },
  };
}

export async function changeUserPassword(
  auth: AuthContext,
  input: {
    current_password?: string;
    new_password: string;
  }
): Promise<{
  ok: true;
  access_token?: string;
  refresh_token?: string;
  message: string;
}> {
  const currentPassword = String(input.current_password || '');
  const newPassword = String(input.new_password || '');
  if (newPassword.length < 6) {
    throw new Error('Le nouveau mot de passe doit contenir au moins 6 caractères.');
  }

  const creds = getSupabaseCredentials();
  const supabase = createSupabaseBaseClient();

  if (creds && supabase && auth.user.mode === 'supabase') {
    if (!currentPassword) {
      throw new Error('Veuillez saisir votre mot de passe actuel pour confirmer la modification.');
    }
    if (currentPassword === newPassword) {
      throw new Error('Le nouveau mot de passe doit être différent du mot de passe actuel.');
    }

    const { data: verifyData, error: verifyErr } = await supabase.auth.signInWithPassword({
      email: auth.user.email,
      password: currentPassword,
    });
    if (verifyErr || !verifyData.session) {
      throw new Error('Le mot de passe actuel est incorrect.');
    }

    const resp = await fetch(`${creds.url}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: creds.key,
        Authorization: `Bearer ${verifyData.session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: newPassword }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      msg?: string;
      message?: string;
      error_description?: string;
    };
    if (!resp.ok) {
      throw new Error(
        translateSupabaseAuthError(
          body.msg || body.message || body.error_description || 'Impossible de modifier le mot de passe.'
        )
      );
    }

    const { data: refreshedLogin } = await supabase.auth.signInWithPassword({
      email: auth.user.email,
      password: newPassword,
    });

    return {
      ok: true,
      access_token: refreshedLogin.session?.access_token || verifyData.session.access_token,
      refresh_token: refreshedLogin.session?.refresh_token || verifyData.session.refresh_token,
      message: 'Changement de mot de passe confirmé et appliqué.',
    };
  }

  // Local mode
  const users = readLocalUsers();
  const idx = users.findIndex((u) => u.id === auth.user.id);
  if (idx === -1 || auth.user.id === 'local-demo') {
    throw new Error(
      'Le compte de démonstration local ne possède pas de mot de passe. Créez un compte dédié pour utiliser cette fonction.'
    );
  }
  if (!currentPassword || users[idx].password_hash !== hashPassword(currentPassword)) {
    throw new Error('Le mot de passe actuel est incorrect.');
  }
  users[idx] = {
    ...users[idx],
    password_hash: hashPassword(newPassword),
  };
  writeLocalUsers(users);
  return {
    ok: true,
    message: 'Changement de mot de passe confirmé et appliqué.',
  };
}

export async function deleteUserAccount(
  auth: AuthContext,
  input: {
    confirmation: string;
    current_password?: string;
  }
): Promise<{ ok: true }> {
  if (String(input.confirmation || '').trim().toUpperCase() !== 'SUPPRIMER') {
    throw new Error('Veuillez saisir SUPPRIMER pour confirmer la suppression définitive.');
  }

  const creds = getSupabaseCredentials();
  const baseSupabase = createSupabaseBaseClient();

  if (creds && baseSupabase && auth.user.mode === 'supabase') {
    const currentPassword = String(input.current_password || '');
    if (!currentPassword) {
      throw new Error('Veuillez saisir votre mot de passe actuel pour confirmer la suppression.');
    }
    const { data: verifyData, error: verifyErr } = await baseSupabase.auth.signInWithPassword({
      email: auth.user.email,
      password: currentPassword,
    });
    if (verifyErr || !verifyData.session) {
      throw new Error('Mot de passe actuel incorrect.');
    }

    const adminClient = createSupabaseAdminClient();
    const dataClient = adminClient || createSupabaseUserClient(verifyData.session.access_token);
    if (dataClient) {
      await Promise.all([
        dataClient.from('budget_alerts').delete().eq('user_id', auth.user.id),
        dataClient.from('transactions').delete().eq('user_id', auth.user.id),
        dataClient.from('recurring_rules').delete().eq('user_id', auth.user.id),
        dataClient.from('monthly_budgets').delete().eq('user_id', auth.user.id),
        dataClient.from('categories').delete().eq('user_id', auth.user.id),
        dataClient.from('payment_methods').delete().eq('user_id', auth.user.id),
      ]);
    }

    if (!adminClient) {
      throw new Error(
        'La clé SUPABASE_SERVICE_ROLE_KEY est requise côté serveur pour supprimer définitivement un compte Supabase Auth.'
      );
    }

    await deleteAvatarImage(auth.user.id);
    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(auth.user.id);
    if (deleteErr) {
      throw new Error(translateSupabaseAuthError(deleteErr.message));
    }
    return { ok: true };
  }

  await deleteAvatarImage(auth.user.id);

  // Local fallback account deletion
  const users = readLocalUsers();
  const existing = users.find((u) => u.id === auth.user.id);
  if (existing && auth.user.id !== 'local-demo') {
    if (
      existing.password_hash &&
      (!input.current_password || existing.password_hash !== hashPassword(input.current_password))
    ) {
      throw new Error('Mot de passe actuel incorrect.');
    }
  }
  const filtered = users.filter((u) => u.id !== auth.user.id);
  writeLocalUsers(filtered);
  if (auth.user.id === 'local-demo' && fs.existsSync(DATA_FILE)) {
    fs.unlinkSync(DATA_FILE);
  }
  return { ok: true };
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    (code === '42703' || code === 'PGRST204' || msg.includes('column')) &&
    msg.includes(columnName.toLowerCase())
  );
}

function normalizeCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type === 'income' ? 'income' : 'expense',
    color: String(row.color || '#0F172A'),
    icon: String(row.icon || 'Wallet'),
    default_budget: Number(row.default_budget || 0),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function normalizePaymentMethod(row: Record<string, unknown>): PaymentMethod {
  return {
    id: String(row.id),
    name: String(row.name),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function normalizeBudget(row: Record<string, unknown>): MonthlyBudget {
  return {
    id: String(row.id),
    month_key: String(row.month_key),
    category_id: String(row.category_id),
    limit_amount: Number(row.limit_amount || 0),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function normalizeTransaction(row: Record<string, unknown>): Transaction {
  const pmVal =
    row.payment_method != null && String(row.payment_method).trim() !== ''
      ? String(row.payment_method)
      : String(row.note || '');
  return {
    id: String(row.id),
    type: row.type === 'income' ? 'income' : 'expense',
    amount: Number(row.amount || 0),
    month_key: String(row.month_key),
    occurred_on: String(row.occurred_on).slice(0, 10),
    label: String(row.label),
    payment_method: pmVal,
    category_id: String(row.category_id),
    recurring_rule_id: row.recurring_rule_id ? String(row.recurring_rule_id) : null,
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function normalizeRecurring(row: Record<string, unknown>): RecurringRule {
  return {
    id: String(row.id),
    type: row.type === 'income' ? 'income' : 'expense',
    label: String(row.label),
    amount: Number(row.amount || 0),
    category_id: String(row.category_id),
    day_of_month: Number(row.day_of_month || 1),
    start_month: String(row.start_month),
    is_active: Boolean(row.is_active),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

function normalizeAlert(row: Record<string, unknown>, categories: Category[]): BudgetAlert {
  const cat = categories.find((c) => c.id === String(row.category_id));
  return {
    id: String(row.id),
    month_key: String(row.month_key),
    category_id: String(row.category_id),
    category_name: cat?.name,
    threshold: Number(row.threshold) === 100 ? 100 : 80,
    spent_amount: Number(row.spent_amount || 0),
    limit_amount: Number(row.limit_amount || 0),
    is_read: Boolean(row.is_read),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

async function fetchAllSupabasePages<T extends Record<string, unknown>>(
  buildQuery: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>
): Promise<{ data: T[]; error: { message: string } | null }> {
  const PAGE_SIZE = 1000;
  const all: T[] = [];
  let offset = 0;

  while (true) {
    const { data, error } = await buildQuery(offset, offset + PAGE_SIZE - 1);
    if (error) return { data: all, error };
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { data: all, error: null };
}

async function evaluateAlertsForMonth(
  monthKey: string,
  userId: string,
  supabase: SupabaseClient | null,
  localData: LocalStoreData | null
): Promise<BudgetAlert[]> {
  const newlyTriggered: BudgetAlert[] = [];

  if (supabase) {
    const [catRes, budRes, txRes, alertRes] = await Promise.all([
      supabase.from('categories').select('*').eq('user_id', userId),
      supabase.from('monthly_budgets').select('*').eq('user_id', userId).eq('month_key', monthKey),
      fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
        supabase
          .from('transactions')
          .select('*')
          .eq('user_id', userId)
          .eq('month_key', monthKey)
          .eq('type', 'expense')
          .order('id', { ascending: true })
          .range(from, to)
      ),
      supabase.from('budget_alerts').select('*').eq('user_id', userId).eq('month_key', monthKey),
    ]);

    const categories = (catRes.data || []).map((r) => normalizeCategory(r));
    const expenseCatIds = new Set(
      categories.filter((c) => c.type === 'expense').map((c) => c.id)
    );
    const budgets = (budRes.data || [])
      .map((r) => normalizeBudget(r))
      .filter((b) => expenseCatIds.has(b.category_id));
    const transactions = (txRes.data || []).map((r) => normalizeTransaction(r));
    const existingAlerts = (alertRes.data || []).map((r) => normalizeAlert(r, categories));

    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      spentByCat.set(
        tx.category_id,
        Math.round(((spentByCat.get(tx.category_id) || 0) + tx.amount) * 100) / 100
      );
    }

    for (const budget of budgets) {
      const limit = budget.limit_amount;
      if (limit <= 0) continue;
      const spent = spentByCat.get(budget.category_id) || 0;
      const ratio = spent / limit;
      const alert80 = existingAlerts.find(
        (a) => a.category_id === budget.category_id && a.threshold === 80
      );
      const alert100 = existingAlerts.find(
        (a) => a.category_id === budget.category_id && a.threshold === 100
      );

      if (ratio >= 1) {
        if (!alert100) {
          const { data: inserted } = await supabase
            .from('budget_alerts')
            .insert({
              user_id: userId,
              month_key: monthKey,
              category_id: budget.category_id,
              threshold: 100,
              spent_amount: spent,
              limit_amount: limit,
              is_read: false,
            })
            .select('*')
            .single();
          if (inserted) {
            newlyTriggered.push(normalizeAlert(inserted, categories));
          }
        }
      } else if (ratio >= 0.8) {
        if (alert100) {
          await supabase.from('budget_alerts').delete().eq('id', alert100.id).eq('user_id', userId);
        }
        if (!alert80) {
          const { data: inserted } = await supabase
            .from('budget_alerts')
            .insert({
              user_id: userId,
              month_key: monthKey,
              category_id: budget.category_id,
              threshold: 80,
              spent_amount: spent,
              limit_amount: limit,
              is_read: false,
            })
            .select('*')
            .single();
          if (inserted) {
            newlyTriggered.push(normalizeAlert(inserted, categories));
          }
        }
      } else {
        if (alert80) {
          await supabase.from('budget_alerts').delete().eq('id', alert80.id).eq('user_id', userId);
        }
        if (alert100) {
          await supabase.from('budget_alerts').delete().eq('id', alert100.id).eq('user_id', userId);
        }
      }
    }

    return newlyTriggered;
  }

  const data = localData || readLocalStore();
  const categories = data.categories;
  const expenseCatIds = new Set(
    categories.filter((c) => c.type === 'expense').map((c) => c.id)
  );
  const budgets = data.budgets.filter(
    (b) => b.month_key === monthKey && expenseCatIds.has(b.category_id)
  );
  const transactions = data.transactions.filter(
    (t) => t.month_key === monthKey && t.type === 'expense'
  );

  const spentByCat = new Map<string, number>();
  for (const tx of transactions) {
    spentByCat.set(tx.category_id, (spentByCat.get(tx.category_id) || 0) + tx.amount);
  }

  let changed = false;
  for (const budget of budgets) {
    const limit = budget.limit_amount;
    if (limit <= 0) continue;
    const spent = spentByCat.get(budget.category_id) || 0;
    const ratio = spent / limit;

    const alert80 = data.alerts.find(
      (a) => a.month_key === monthKey && a.category_id === budget.category_id && a.threshold === 80
    );
    const alert100 = data.alerts.find(
      (a) => a.month_key === monthKey && a.category_id === budget.category_id && a.threshold === 100
    );

    if (ratio >= 1) {
      if (!alert100) {
        const cat = categories.find((c) => c.id === budget.category_id);
        const created: BudgetAlert = {
          id: crypto.randomUUID(),
          month_key: monthKey,
          category_id: budget.category_id,
          category_name: cat?.name,
          threshold: 100,
          spent_amount: spent,
          limit_amount: limit,
          is_read: false,
          created_at: new Date().toISOString(),
        };
        data.alerts.push(created);
        newlyTriggered.push(created);
        changed = true;
      }
    } else if (ratio >= 0.8) {
      if (alert100) {
        data.alerts = data.alerts.filter((a) => a.id !== alert100.id);
        changed = true;
      }
      if (!alert80) {
        const cat = categories.find((c) => c.id === budget.category_id);
        const created: BudgetAlert = {
          id: crypto.randomUUID(),
          month_key: monthKey,
          category_id: budget.category_id,
          category_name: cat?.name,
          threshold: 80,
          spent_amount: spent,
          limit_amount: limit,
          is_read: false,
          created_at: new Date().toISOString(),
        };
        data.alerts.push(created);
        newlyTriggered.push(created);
        changed = true;
      }
    } else {
      if (alert80 || alert100) {
        data.alerts = data.alerts.filter(
          (a) => !(a.month_key === monthKey && a.category_id === budget.category_id)
        );
        changed = true;
      }
    }
  }

  if (changed) writeLocalStore(data);
  return newlyTriggered;
}

async function ensureMonthBudgetsAndRecurring(
  monthKey: string,
  userId: string,
  supabase: SupabaseClient | null,
  forceRecurringSync = false
): Promise<{ generatedCount: number }> {
  let generatedCount = 0;

  if (supabase) {
    const [catRes, budRes, recRes, txRes] = await Promise.all([
      supabase.from('categories').select('*').eq('user_id', userId),
      supabase.from('monthly_budgets').select('*').eq('user_id', userId).eq('month_key', monthKey),
      supabase.from('recurring_rules').select('*').eq('user_id', userId).eq('is_active', true),
      supabase
        .from('transactions')
        .select('recurring_rule_id')
        .eq('user_id', userId)
        .eq('month_key', monthKey)
        .not('recurring_rule_id', 'is', null),
    ]);

    const categories = (catRes.data || []).map((r) => normalizeCategory(r));
    const existingBudgets = (budRes.data || []).map((r) => normalizeBudget(r));
    const existingBudgetCatIds = new Set(existingBudgets.map((b) => b.category_id));

    const missingBudgets = categories
      .filter((c) => !existingBudgetCatIds.has(c.id))
      .map((c) => ({
        user_id: userId,
        month_key: monthKey,
        category_id: c.id,
        limit_amount: c.default_budget,
      }));

    if (missingBudgets.length > 0) {
      await supabase
        .from('monthly_budgets')
        .upsert(missingBudgets, { onConflict: 'month_key,category_id' });
    }

    const activeRules = (recRes.data || [])
      .map((r) => normalizeRecurring(r))
      .filter((r) => r.start_month <= monthKey);
    const existingRuleIds = new Set(
      (txRes.data || []).map((r) => String((r as { recurring_rule_id: string }).recurring_rule_id))
    );

    const toInsert = activeRules
      .filter((r) => {
        if (existingRuleIds.has(r.id)) return false;
        if (!forceRecurringSync && suppressedRecurringKeys.has(`${userId}:${r.id}:${monthKey}`)) {
          return false;
        }
        return true;
      })
      .map((r) => ({
        user_id: userId,
        type: r.type,
        amount: r.amount,
        month_key: monthKey,
        occurred_on: clampDayForMonth(monthKey, r.day_of_month),
        label: r.label,
        payment_method: r.type === 'income' ? 'Virement bancaire' : 'Prélèvement automatique',
        category_id: r.category_id,
        recurring_rule_id: r.id,
      }));

    if (toInsert.length > 0) {
      let { data: inserted, error: insertErr } = await supabase
        .from('transactions')
        .insert(toInsert)
        .select('id');
      if (insertErr && isMissingColumnError(insertErr, 'payment_method')) {
        const fallbackRows = toInsert.map(({ payment_method, ...rest }) => ({
          ...rest,
          note: payment_method,
        }));
        const retry = await supabase.from('transactions').insert(fallbackRows).select('id');
        inserted = retry.data;
      }
      generatedCount = inserted?.length || 0;
    }

    return { generatedCount };
  }

  const data = readLocalStore();
  let changed = false;

  const existingBudgetCatIds = new Set(
    data.budgets.filter((b) => b.month_key === monthKey).map((b) => b.category_id)
  );
  for (const cat of data.categories) {
    if (!existingBudgetCatIds.has(cat.id)) {
      const priorBudget = data.budgets
        .filter((b) => b.category_id === cat.id && b.month_key < monthKey)
        .sort((a, b) => b.month_key.localeCompare(a.month_key))[0];
      data.budgets.push({
        id: crypto.randomUUID(),
        month_key: monthKey,
        category_id: cat.id,
        limit_amount: priorBudget ? priorBudget.limit_amount : cat.default_budget,
        created_at: new Date().toISOString(),
      });
      changed = true;
    }
  }

  const existingRuleIds = new Set(
    data.transactions
      .filter((t) => t.month_key === monthKey && t.recurring_rule_id)
      .map((t) => t.recurring_rule_id!)
  );

  for (const rule of data.recurringRules) {
    if (!rule.is_active || rule.start_month > monthKey) continue;
    if (existingRuleIds.has(rule.id)) continue;
    if (!forceRecurringSync && suppressedRecurringKeys.has(`${userId}:${rule.id}:${monthKey}`)) {
      continue;
    }

    data.transactions.push({
      id: crypto.randomUUID(),
      type: rule.type,
      amount: rule.amount,
      month_key: monthKey,
      occurred_on: clampDayForMonth(monthKey, rule.day_of_month),
      label: rule.label,
      payment_method: rule.type === 'income' ? 'Virement bancaire' : 'Prélèvement automatique',
      category_id: rule.category_id,
      recurring_rule_id: rule.id,
      created_at: new Date().toISOString(),
    });
    generatedCount += 1;
    changed = true;
  }

  if (changed) writeLocalStore(data);
  return { generatedCount };
}

export async function getBootstrap(
  auth: AuthContext,
  monthKeyInput?: string
): Promise<BootstrapPayload> {
  const monthKey =
    monthKeyInput && /^\d{4}-\d{2}$/.test(monthKeyInput)
      ? monthKeyInput
      : getCurrentMonthKey();

  const { supabase, status } = await checkStorageStatus(auth.accessToken);
  const historyMonths = [-5, -4, -3, -2, -1, 0].map((d) => shiftMonthKey(monthKey, d));

  const currentRealMonth = getCurrentMonthKey();
  const buildBounds = (earliestTxMonth: string | null, latestTxMonth: string | null) => {
    const currentYear = Number(currentRealMonth.slice(0, 4));
    const latestTxYear = latestTxMonth ? Number(latestTxMonth.slice(0, 4)) : currentYear;
    const maxYear = Math.max(currentYear + 1, latestTxYear + 1);
    const maxMonth = `${maxYear}-12`;
    const minMonth = earliestTxMonth && earliestTxMonth <= maxMonth ? earliestTxMonth : currentRealMonth;
    return {
      minMonth,
      maxMonth,
      earliestTransactionMonth: earliestTxMonth,
      latestTransactionMonth: latestTxMonth,
    };
  };

  if (supabase && !status.tablesMissing) {
    await ensureMonthBudgetsAndRecurring(monthKey, auth.user.id, supabase, false);
    const newlyTriggeredAlerts = await evaluateAlertsForMonth(monthKey, auth.user.id, supabase, null);

    const [catRes, pmRes, budRes, txRes, histTxRes, recRes, alertRes, minTxRes, maxTxRes] =
      await Promise.all([
        supabase
          .from('categories')
          .select('*')
          .eq('user_id', auth.user.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('payment_methods')
          .select('*')
          .eq('user_id', auth.user.id)
          .order('name', { ascending: true }),
        supabase
          .from('monthly_budgets')
          .select('*')
          .eq('user_id', auth.user.id)
          .eq('month_key', monthKey),
        fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
          supabase
            .from('transactions')
            .select('*')
            .eq('user_id', auth.user.id)
            .eq('month_key', monthKey)
            .order('occurred_on', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(from, to)
        ),
        fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
          supabase
            .from('transactions')
            .select('month_key, type, amount')
            .eq('user_id', auth.user.id)
            .in('month_key', historyMonths)
            .order('id', { ascending: true })
            .range(from, to)
        ),
        supabase
          .from('recurring_rules')
          .select('*')
          .eq('user_id', auth.user.id)
          .order('day_of_month', { ascending: true }),
        supabase
          .from('budget_alerts')
          .select('*')
          .eq('user_id', auth.user.id)
          .eq('month_key', monthKey)
          .order('created_at', { ascending: false }),
        supabase
          .from('transactions')
          .select('month_key')
          .eq('user_id', auth.user.id)
          .order('month_key', { ascending: true })
          .limit(1),
        supabase
          .from('transactions')
          .select('month_key')
          .eq('user_id', auth.user.id)
          .order('month_key', { ascending: false })
          .limit(1),
      ]);

    const pmTableMissing = Boolean(pmRes.error && isMissingTableError(pmRes.error));
    const paymentMethods = pmTableMissing
      ? []
      : (pmRes.data || []).map((r) => normalizePaymentMethod(r));
    const categories = (catRes.data || []).map((r) => normalizeCategory(r));
    const budgets = (budRes.data || []).map((r) => normalizeBudget(r));
    const transactions = (txRes.data || []).map((r) => normalizeTransaction(r));
    const recurringRules = (recRes.data || []).map((r) => normalizeRecurring(r));
    const alerts = (alertRes.data || []).map((r) => normalizeAlert(r, categories));

    const earliestTxRow = (minTxRes.data || [])[0] as { month_key?: unknown } | undefined;
    const latestTxRow = (maxTxRes.data || [])[0] as { month_key?: unknown } | undefined;
    const earliestTxMonth =
      earliestTxRow?.month_key && /^\d{4}-\d{2}$/.test(String(earliestTxRow.month_key))
        ? String(earliestTxRow.month_key)
        : null;
    const latestTxMonth =
      latestTxRow?.month_key && /^\d{4}-\d{2}$/.test(String(latestTxRow.month_key))
        ? String(latestTxRow.month_key)
        : null;

    const historyMap = new Map<string, { incomeCents: number; expenseCents: number }>();
    historyMonths.forEach((mk) => historyMap.set(mk, { incomeCents: 0, expenseCents: 0 }));

    for (const row of histTxRes.data || []) {
      const r = row as { month_key: string; type: string; amount: unknown };
      const bucket = historyMap.get(r.month_key);
      if (!bucket) continue;
      const cents = Math.round(Number(r.amount || 0) * 100);
      if (r.type === 'income') bucket.incomeCents += cents;
      else bucket.expenseCents += cents;
    }

    const history: MonthlyHistoryPoint[] = historyMonths.map((mk) => {
      const b = historyMap.get(mk)!;
      const income = b.incomeCents / 100;
      const expense = b.expenseCents / 100;
      return {
        month_key: mk,
        label: formatShortFrenchMonth(mk),
        income,
        expense,
        net: (b.incomeCents - b.expenseCents) / 100,
      };
    });

    return {
      monthKey,
      user: auth.user,
      categories,
      paymentMethods,
      budgets,
      transactions,
      recurringRules,
      alerts,
      newlyTriggeredAlerts,
      history,
      storageStatus: { ...status, paymentMethodsTableMissing: pmTableMissing },
      sqlSchema: SUPABASE_SCHEMA_SQL,
      periodBounds: buildBounds(earliestTxMonth, latestTxMonth),
    };
  }

  // Local fallback (or Supabase tables missing while authenticated)
  if (status.tablesMissing) {
    const emptyHistory: MonthlyHistoryPoint[] = historyMonths.map((mk) => ({
      month_key: mk,
      label: formatShortFrenchMonth(mk),
      income: 0,
      expense: 0,
      net: 0,
    }));
    return {
      monthKey,
      user: auth.user,
      categories: [],
      paymentMethods: [],
      budgets: [],
      transactions: [],
      recurringRules: [],
      alerts: [],
      newlyTriggeredAlerts: [],
      history: emptyHistory,
      storageStatus: status,
      sqlSchema: SUPABASE_SCHEMA_SQL,
      periodBounds: buildBounds(null, null),
    };
  }

  await ensureMonthBudgetsAndRecurring(monthKey, auth.user.id, null, false);
  const data = readLocalStore();
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(monthKey, auth.user.id, null, data);
  const refreshed = readLocalStore();

  const categories = refreshed.categories;
  const paymentMethods = [...refreshed.paymentMethods].sort((a, b) =>
    a.name.localeCompare(b.name, 'fr')
  );
  const budgets = refreshed.budgets.filter((b) => b.month_key === monthKey);
  const transactions = refreshed.transactions
    .filter((t) => t.month_key === monthKey)
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on));
  const recurringRules = [...refreshed.recurringRules].sort(
    (a, b) => a.day_of_month - b.day_of_month
  );
  const alerts = refreshed.alerts
    .filter((a) => a.month_key === monthKey)
    .map((a) => ({
      ...a,
      category_name: categories.find((c) => c.id === a.category_id)?.name,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const history: MonthlyHistoryPoint[] = historyMonths.map((mk) => {
    const monthTx = refreshed.transactions.filter((t) => t.month_key === mk);
    const income = monthTx
      .filter((t) => t.type === 'income')
      .reduce((acc, t) => acc + t.amount, 0);
    const expense = monthTx
      .filter((t) => t.type === 'expense')
      .reduce((acc, t) => acc + t.amount, 0);
    return {
      month_key: mk,
      label: formatShortFrenchMonth(mk),
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      net: Math.round((income - expense) * 100) / 100,
    };
  });

  let localEarliest: string | null = null;
  let localLatest: string | null = null;
  for (const t of refreshed.transactions) {
    if (!/^\d{4}-\d{2}$/.test(t.month_key)) continue;
    if (!localEarliest || t.month_key < localEarliest) localEarliest = t.month_key;
    if (!localLatest || t.month_key > localLatest) localLatest = t.month_key;
  }

  return {
    monthKey,
    user: auth.user,
    categories,
    paymentMethods,
    budgets,
    transactions,
    recurringRules,
    alerts,
    newlyTriggeredAlerts,
    history,
    storageStatus: status,
    sqlSchema: SUPABASE_SCHEMA_SQL,
    periodBounds: buildBounds(localEarliest, localLatest),
  };
}

export async function createCategory(
  auth: AuthContext,
  input: {
    name: string;
    type: TransactionType;
    color: string;
    icon: string;
    default_budget: number;
    month_key?: string;
  }
): Promise<Category> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const cleanBudget = Math.max(0, Math.round(Number(input.default_budget || 0) * 100) / 100);

  if (supabase) {
    const { data, error } = await supabase
      .from('categories')
      .insert({
        user_id: auth.user.id,
        name: input.name.trim(),
        type: input.type,
        color: input.color,
        icon: input.icon,
        default_budget: cleanBudget,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    const created = normalizeCategory(data);
    if (input.month_key) {
      await supabase.from('monthly_budgets').upsert(
        {
          user_id: auth.user.id,
          month_key: input.month_key,
          category_id: created.id,
          limit_amount: cleanBudget,
        },
        { onConflict: 'month_key,category_id' }
      );
    }
    return created;
  }

  const data = readLocalStore();
  const created: Category = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    type: input.type,
    color: input.color,
    icon: input.icon,
    default_budget: cleanBudget,
    created_at: new Date().toISOString(),
  };
  data.categories.push(created);
  if (input.month_key) {
    data.budgets.push({
      id: crypto.randomUUID(),
      month_key: input.month_key,
      category_id: created.id,
      limit_amount: cleanBudget,
      created_at: new Date().toISOString(),
    });
  }
  writeLocalStore(data);
  return created;
}

export async function updateCategory(
  auth: AuthContext,
  id: string,
  input: {
    name: string;
    type: TransactionType;
    color: string;
    icon: string;
    default_budget: number;
    month_key?: string;
  }
): Promise<Category> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const cleanBudget = Math.max(0, Math.round(Number(input.default_budget || 0) * 100) / 100);

  if (supabase) {
    const { data: prevCat } = await supabase
      .from('categories')
      .select('default_budget')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .maybeSingle();
    const prevDefault = Number(prevCat?.default_budget || 0);

    const { data, error } = await supabase
      .from('categories')
      .update({
        name: input.name.trim(),
        type: input.type,
        color: input.color,
        icon: input.icon,
        default_budget: cleanBudget,
      })
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (input.month_key) {
      const { data: existingMonthBudget } = await supabase
        .from('monthly_budgets')
        .select('id, limit_amount')
        .eq('user_id', auth.user.id)
        .eq('month_key', input.month_key)
        .eq('category_id', id)
        .maybeSingle();
      if (
        !existingMonthBudget ||
        Number(existingMonthBudget.limit_amount || 0) === prevDefault
      ) {
        await supabase.from('monthly_budgets').upsert(
          {
            user_id: auth.user.id,
            month_key: input.month_key,
            category_id: id,
            limit_amount: cleanBudget,
          },
          { onConflict: 'month_key,category_id' }
        );
      }
    }
    return normalizeCategory(data);
  }

  const data = readLocalStore();
  const idx = data.categories.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error('Catégorie introuvable.');
  const prevDefault = Number(data.categories[idx].default_budget || 0);
  const updated: Category = {
    ...data.categories[idx],
    name: input.name.trim(),
    type: input.type,
    color: input.color,
    icon: input.icon,
    default_budget: cleanBudget,
  };
  data.categories[idx] = updated;
  if (input.month_key) {
    const bIdx = data.budgets.findIndex(
      (b) => b.month_key === input.month_key && b.category_id === id
    );
    if (bIdx === -1) {
      data.budgets.push({
        id: crypto.randomUUID(),
        month_key: input.month_key,
        category_id: id,
        limit_amount: cleanBudget,
        created_at: new Date().toISOString(),
      });
    } else if (Number(data.budgets[bIdx].limit_amount || 0) === prevDefault) {
      data.budgets[bIdx] = { ...data.budgets[bIdx], limit_amount: cleanBudget };
    }
  }
  writeLocalStore(data);
  return updated;
}

export async function deleteCategory(auth: AuthContext, id: string): Promise<void> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { error } = await supabase
      .from('categories')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) throw new Error(error.message);
    return;
  }
  const data = readLocalStore();
  data.categories = data.categories.filter((c) => c.id !== id);
  data.budgets = data.budgets.filter((b) => b.category_id !== id);
  data.transactions = data.transactions.filter((t) => t.category_id !== id);
  data.recurringRules = data.recurringRules.filter((r) => r.category_id !== id);
  data.alerts = data.alerts.filter((a) => a.category_id !== id);
  writeLocalStore(data);
}

export async function upsertMonthlyBudget(
  auth: AuthContext,
  input: {
    month_key: string;
    category_id: string;
    limit_amount: number;
  }
): Promise<{ budget: MonthlyBudget; newlyTriggeredAlerts: BudgetAlert[] }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const limitAmount = Math.max(0, Number(input.limit_amount || 0));

  if (supabase) {
    const { data, error } = await supabase
      .from('monthly_budgets')
      .upsert(
        {
          user_id: auth.user.id,
          month_key: input.month_key,
          category_id: input.category_id,
          limit_amount: limitAmount,
        },
        { onConflict: 'month_key,category_id' }
      )
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    const newlyTriggeredAlerts = await evaluateAlertsForMonth(
      input.month_key,
      auth.user.id,
      supabase,
      null
    );
    return { budget: normalizeBudget(data), newlyTriggeredAlerts };
  }

  const data = readLocalStore();
  const existingIdx = data.budgets.findIndex(
    (b) => b.month_key === input.month_key && b.category_id === input.category_id
  );
  let budget: MonthlyBudget;
  if (existingIdx >= 0) {
    data.budgets[existingIdx] = {
      ...data.budgets[existingIdx],
      limit_amount: limitAmount,
    };
    budget = data.budgets[existingIdx];
  } else {
    budget = {
      id: crypto.randomUUID(),
      month_key: input.month_key,
      category_id: input.category_id,
      limit_amount: limitAmount,
      created_at: new Date().toISOString(),
    };
    data.budgets.push(budget);
  }
  writeLocalStore(data);
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(
    input.month_key,
    auth.user.id,
    null,
    data
  );
  return { budget, newlyTriggeredAlerts };
}

export async function createTransaction(
  auth: AuthContext,
  input: {
    type: TransactionType;
    amount: number;
    occurred_on: string;
    label: string;
    payment_method?: string;
    note?: string;
    category_id: string;
  }
): Promise<{ transaction: Transaction; newlyTriggeredAlerts: BudgetAlert[] }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const monthKey = input.occurred_on.slice(0, 7);
  const amount = Math.max(0.01, Number(input.amount));
  const cleanPaymentMethod = (input.payment_method ?? input.note ?? '').trim();

  if (supabase) {
    let { data, error } = await supabase
      .from('transactions')
      .insert({
        user_id: auth.user.id,
        type: input.type,
        amount,
        month_key: monthKey,
        occurred_on: input.occurred_on,
        label: input.label.trim(),
        payment_method: cleanPaymentMethod,
        category_id: input.category_id,
        recurring_rule_id: null,
      })
      .select('*')
      .single();

    if (error && isMissingColumnError(error, 'payment_method')) {
      const retry = await supabase
        .from('transactions')
        .insert({
          user_id: auth.user.id,
          type: input.type,
          amount,
          month_key: monthKey,
          occurred_on: input.occurred_on,
          label: input.label.trim(),
          note: cleanPaymentMethod,
          category_id: input.category_id,
          recurring_rule_id: null,
        })
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw new Error(error.message);
    const newlyTriggeredAlerts = await evaluateAlertsForMonth(
      monthKey,
      auth.user.id,
      supabase,
      null
    );
    return { transaction: normalizeTransaction(data), newlyTriggeredAlerts };
  }

  const data = readLocalStore();
  const transaction: Transaction = {
    id: crypto.randomUUID(),
    type: input.type,
    amount,
    month_key: monthKey,
    occurred_on: input.occurred_on,
    label: input.label.trim(),
    payment_method: cleanPaymentMethod,
    category_id: input.category_id,
    recurring_rule_id: null,
    created_at: new Date().toISOString(),
  };
  data.transactions.push(transaction);
  writeLocalStore(data);
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(monthKey, auth.user.id, null, data);
  return { transaction, newlyTriggeredAlerts };
}

export async function updateTransaction(
  auth: AuthContext,
  id: string,
  input: {
    type: TransactionType;
    amount: number;
    occurred_on: string;
    label: string;
    payment_method?: string;
    note?: string;
    category_id: string;
  }
): Promise<{ transaction: Transaction; newlyTriggeredAlerts: BudgetAlert[] }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const monthKey = input.occurred_on.slice(0, 7);
  const amount = Math.max(0.01, Number(input.amount));
  const cleanPaymentMethod = (input.payment_method ?? input.note ?? '').trim();

  if (supabase) {
    const { data: prev } = await supabase
      .from('transactions')
      .select('month_key')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .single();

    let { data, error } = await supabase
      .from('transactions')
      .update({
        type: input.type,
        amount,
        month_key: monthKey,
        occurred_on: input.occurred_on,
        label: input.label.trim(),
        payment_method: cleanPaymentMethod,
        category_id: input.category_id,
      })
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();

    if (error && isMissingColumnError(error, 'payment_method')) {
      const retry = await supabase
        .from('transactions')
        .update({
          type: input.type,
          amount,
          month_key: monthKey,
          occurred_on: input.occurred_on,
          label: input.label.trim(),
          note: cleanPaymentMethod,
          category_id: input.category_id,
        })
        .eq('id', id)
        .eq('user_id', auth.user.id)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw new Error(error.message);

    if (prev && prev.month_key !== monthKey) {
      await evaluateAlertsForMonth(String(prev.month_key), auth.user.id, supabase, null);
    }
    const newlyTriggeredAlerts = await evaluateAlertsForMonth(
      monthKey,
      auth.user.id,
      supabase,
      null
    );
    return { transaction: normalizeTransaction(data), newlyTriggeredAlerts };
  }

  const data = readLocalStore();
  const idx = data.transactions.findIndex((t) => t.id === id);
  if (idx === -1) throw new Error('Transaction introuvable.');
  const prevMonth = data.transactions[idx].month_key;
  const updated: Transaction = {
    ...data.transactions[idx],
    type: input.type,
    amount,
    month_key: monthKey,
    occurred_on: input.occurred_on,
    label: input.label.trim(),
    payment_method: cleanPaymentMethod,
    category_id: input.category_id,
  };
  data.transactions[idx] = updated;
  writeLocalStore(data);
  if (prevMonth !== monthKey) {
    await evaluateAlertsForMonth(prevMonth, auth.user.id, null, data);
  }
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(monthKey, auth.user.id, null, data);
  return { transaction: updated, newlyTriggeredAlerts };
}

export async function deleteTransaction(auth: AuthContext, id: string): Promise<void> {
  const { supabase } = await checkStorageStatus(auth.accessToken);

  if (supabase) {
    const { data: tx } = await supabase
      .from('transactions')
      .select('month_key, recurring_rule_id')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .single();
    if (tx?.recurring_rule_id) {
      suppressedRecurringKeys.add(`${auth.user.id}:${tx.recurring_rule_id}:${tx.month_key}`);
    }
    const { error } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) throw new Error(error.message);
    if (tx?.month_key) {
      await evaluateAlertsForMonth(String(tx.month_key), auth.user.id, supabase, null);
    }
    return;
  }

  const data = readLocalStore();
  const existing = data.transactions.find((t) => t.id === id);
  if (existing?.recurring_rule_id) {
    suppressedRecurringKeys.add(
      `${auth.user.id}:${existing.recurring_rule_id}:${existing.month_key}`
    );
  }
  data.transactions = data.transactions.filter((t) => t.id !== id);
  writeLocalStore(data);
  if (existing) {
    await evaluateAlertsForMonth(existing.month_key, auth.user.id, null, data);
  }
}

export async function createRecurringRule(
  auth: AuthContext,
  input: {
    type: TransactionType;
    label: string;
    amount: number;
    category_id: string;
    day_of_month: number;
    start_month: string;
    is_active?: boolean;
  }
): Promise<{ rule: RecurringRule; newlyTriggeredAlerts: BudgetAlert[] }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const day = Math.min(28, Math.max(1, Number(input.day_of_month || 1)));
  const amount = Math.max(0.01, Number(input.amount));

  if (supabase) {
    const { data, error } = await supabase
      .from('recurring_rules')
      .insert({
        user_id: auth.user.id,
        type: input.type,
        label: input.label.trim(),
        amount,
        category_id: input.category_id,
        day_of_month: day,
        start_month: input.start_month,
        is_active: input.is_active !== false,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    const rule = normalizeRecurring(data);
    await ensureMonthBudgetsAndRecurring(input.start_month, auth.user.id, supabase, true);
    const newlyTriggeredAlerts = await evaluateAlertsForMonth(
      input.start_month,
      auth.user.id,
      supabase,
      null
    );
    return { rule, newlyTriggeredAlerts };
  }

  const data = readLocalStore();
  const rule: RecurringRule = {
    id: crypto.randomUUID(),
    type: input.type,
    label: input.label.trim(),
    amount,
    category_id: input.category_id,
    day_of_month: day,
    start_month: input.start_month,
    is_active: input.is_active !== false,
    created_at: new Date().toISOString(),
  };
  data.recurringRules.push(rule);
  writeLocalStore(data);
  await ensureMonthBudgetsAndRecurring(input.start_month, auth.user.id, null, true);
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(
    input.start_month,
    auth.user.id,
    null,
    data
  );
  return { rule, newlyTriggeredAlerts };
}

export async function updateRecurringRule(
  auth: AuthContext,
  id: string,
  input: Partial<{
    type: TransactionType;
    label: string;
    amount: number;
    category_id: string;
    day_of_month: number;
    start_month: string;
    is_active: boolean;
  }>
): Promise<RecurringRule> {
  const { supabase } = await checkStorageStatus(auth.accessToken);

  if (supabase) {
    const payload: Record<string, unknown> = {};
    if (input.type !== undefined) payload.type = input.type;
    if (input.label !== undefined) payload.label = input.label.trim();
    if (input.amount !== undefined) payload.amount = Math.max(0.01, Number(input.amount));
    if (input.category_id !== undefined) payload.category_id = input.category_id;
    if (input.day_of_month !== undefined)
      payload.day_of_month = Math.min(28, Math.max(1, Number(input.day_of_month)));
    if (input.start_month !== undefined) payload.start_month = input.start_month;
    if (input.is_active !== undefined) payload.is_active = input.is_active;

    const { data, error } = await supabase
      .from('recurring_rules')
      .update(payload)
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return normalizeRecurring(data);
  }

  const data = readLocalStore();
  const idx = data.recurringRules.findIndex((r) => r.id === id);
  if (idx === -1) throw new Error('Règle récurrente introuvable.');
  const current = data.recurringRules[idx];
  const updated: RecurringRule = {
    ...current,
    type: input.type ?? current.type,
    label: input.label !== undefined ? input.label.trim() : current.label,
    amount: input.amount !== undefined ? Math.max(0.01, Number(input.amount)) : current.amount,
    category_id: input.category_id ?? current.category_id,
    day_of_month:
      input.day_of_month !== undefined
        ? Math.min(28, Math.max(1, Number(input.day_of_month)))
        : current.day_of_month,
    start_month: input.start_month ?? current.start_month,
    is_active: input.is_active !== undefined ? input.is_active : current.is_active,
  };
  data.recurringRules[idx] = updated;
  writeLocalStore(data);
  return updated;
}

export async function deleteRecurringRule(auth: AuthContext, id: string): Promise<void> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { error } = await supabase
      .from('recurring_rules')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) throw new Error(error.message);
    return;
  }
  const data = readLocalStore();
  data.recurringRules = data.recurringRules.filter((r) => r.id !== id);
  writeLocalStore(data);
}

export async function syncRecurringMonth(
  auth: AuthContext,
  monthKey: string
): Promise<{ generatedCount: number; newlyTriggeredAlerts: BudgetAlert[] }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  for (const key of Array.from(suppressedRecurringKeys)) {
    if (key.startsWith(`${auth.user.id}:`) && key.endsWith(`:${monthKey}`)) {
      suppressedRecurringKeys.delete(key);
    }
  }
  const { generatedCount } = await ensureMonthBudgetsAndRecurring(
    monthKey,
    auth.user.id,
    supabase,
    true
  );
  const newlyTriggeredAlerts = await evaluateAlertsForMonth(
    monthKey,
    auth.user.id,
    supabase,
    null
  );
  return { generatedCount, newlyTriggeredAlerts };
}

export async function markAlertsRead(auth: AuthContext, alertIds: string[]): Promise<void> {
  if (alertIds.length === 0) return;
  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    await supabase
      .from('budget_alerts')
      .update({ is_read: true })
      .eq('user_id', auth.user.id)
      .in('id', alertIds);
    return;
  }
  const data = readLocalStore();
  const idSet = new Set(alertIds);
  data.alerts = data.alerts.map((a) => (idSet.has(a.id) ? { ...a, is_read: true } : a));
  writeLocalStore(data);
}

export async function seedDefaultCategoriesInSupabase(
  auth: AuthContext,
  monthKey: string
): Promise<number> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (!supabase) return 0;

  const { data: existing } = await supabase
    .from('categories')
    .select('id')
    .eq('user_id', auth.user.id)
    .limit(1);
  if (existing && existing.length > 0) return 0;

  const defaults = getDefaultFrenchCategories().map((c) => ({
    ...c,
    user_id: auth.user.id,
  }));
  const { data: inserted, error } = await supabase
    .from('categories')
    .insert(defaults)
    .select('*');
  if (error) throw new Error(error.message);

  const cats = (inserted || []).map((r) => normalizeCategory(r));
  const budgetsToInsert = cats.map((c) => ({
    user_id: auth.user.id,
    month_key: monthKey,
    category_id: c.id,
    limit_amount: c.default_budget,
  }));
  if (budgetsToInsert.length > 0) {
    await supabase
      .from('monthly_budgets')
      .upsert(budgetsToInsert, { onConflict: 'month_key,category_id' });
  }
  return cats.length;
}

const IMPORT_COLOR_CYCLE = [
  '#1E293B',
  '#0F766E',
  '#1D4ED8',
  '#7C3AED',
  '#BE123C',
  '#B45309',
  '#475569',
];

export async function importCategories(
  auth: AuthContext,
  items: Array<{
    name: string;
    type: TransactionType;
    color?: string;
    icon?: string;
    default_budget?: number;
  }>,
  monthKey?: string
): Promise<{ createdCount: number; skippedCount: number }> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const validItems = items
    .map((item) => ({
      name: String(item.name || '').trim(),
      type: (item.type === 'income' ? 'income' : 'expense') as TransactionType,
      color: item.color && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : '',
      icon: item.icon ? String(item.icon).trim() : '',
      default_budget: Math.max(0, Math.round(Number(item.default_budget || 0) * 100) / 100),
    }))
    .filter((i) => i.name.length > 0);

  if (validItems.length === 0) {
    return { createdCount: 0, skippedCount: 0 };
  }

  if (supabase) {
    const { data: existingRows, error: fetchErr } = await supabase
      .from('categories')
      .select('id, name, type')
      .eq('user_id', auth.user.id);
    if (fetchErr) throw new Error(fetchErr.message);

    const existingKeys = new Set(
      (existingRows || []).map(
        (r) => `${String(r.name).trim().toLowerCase()}::${r.type === 'income' ? 'income' : 'expense'}`
      )
    );

    const toInsert: Array<{
      user_id: string;
      name: string;
      type: TransactionType;
      color: string;
      icon: string;
      default_budget: number;
    }> = [];
    let skippedCount = 0;

    validItems.forEach((item, idx) => {
      const key = `${item.name.toLowerCase()}::${item.type}`;
      if (existingKeys.has(key)) {
        skippedCount += 1;
        return;
      }
      existingKeys.add(key);
      toInsert.push({
        user_id: auth.user.id,
        name: item.name,
        type: item.type,
        color:
          item.color ||
          (item.type === 'income'
            ? '#16A34A'
            : IMPORT_COLOR_CYCLE[idx % IMPORT_COLOR_CYCLE.length]),
        icon: item.icon || (item.type === 'income' ? 'Briefcase' : 'Wallet'),
        default_budget: item.default_budget,
      });
    });

    if (toInsert.length > 0) {
      const { data: inserted, error: insertErr } = await supabase
        .from('categories')
        .insert(toInsert)
        .select('*');
      if (insertErr) throw new Error(insertErr.message);

      if (monthKey && inserted) {
        const budgetsToUpsert = inserted
          .map((r) => normalizeCategory(r))
          .map((c) => ({
            user_id: auth.user.id,
            month_key: monthKey,
            category_id: c.id,
            limit_amount: c.default_budget,
          }));
        if (budgetsToUpsert.length > 0) {
          await supabase
            .from('monthly_budgets')
            .upsert(budgetsToUpsert, { onConflict: 'month_key,category_id' });
        }
      }
    }

    return { createdCount: toInsert.length, skippedCount };
  }

  // Local fallback
  const data = readLocalStore();
  const existingKeys = new Set(
    data.categories.map((c) => `${c.name.trim().toLowerCase()}::${c.type}`)
  );
  let createdCount = 0;
  let skippedCount = 0;

  validItems.forEach((item, idx) => {
    const key = `${item.name.toLowerCase()}::${item.type}`;
    if (existingKeys.has(key)) {
      skippedCount += 1;
      return;
    }
    existingKeys.add(key);
    const created: Category = {
      id: crypto.randomUUID(),
      name: item.name,
      type: item.type,
      color:
        item.color ||
        (item.type === 'income'
          ? '#16A34A'
          : IMPORT_COLOR_CYCLE[idx % IMPORT_COLOR_CYCLE.length]),
      icon: item.icon || (item.type === 'income' ? 'Briefcase' : 'Wallet'),
      default_budget: item.default_budget,
      created_at: new Date().toISOString(),
    };
    data.categories.push(created);
    if (monthKey) {
      data.budgets.push({
        id: crypto.randomUUID(),
        month_key: monthKey,
        category_id: created.id,
        limit_amount: created.default_budget,
        created_at: new Date().toISOString(),
      });
    }
    createdCount += 1;
  });

  writeLocalStore(data);
  return { createdCount, skippedCount };
}

export async function importTransactions(
  auth: AuthContext,
  items: Array<{
    type: TransactionType;
    amount: number;
    occurred_on: string;
    label: string;
    category_name: string;
    payment_method?: string;
    note?: string;
  }>
): Promise<{
  importedCount: number;
  createdCategoriesCount: number;
  createdPaymentMethodsCount: number;
  newlyTriggeredAlerts: BudgetAlert[];
}> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  const validItems = items
    .map((item) => ({
      type: (item.type === 'income' ? 'income' : 'expense') as TransactionType,
      amount: Math.round(Math.abs(Number(item.amount)) * 100) / 100,
      occurred_on: String(item.occurred_on || '').slice(0, 10),
      label: String(item.label || '').trim(),
      category_name: String(item.category_name || 'Divers').trim() || 'Divers',
      payment_method: String(item.payment_method ?? item.note ?? '').trim(),
    }))
    .filter(
      (i) =>
        i.label.length > 0 &&
        Number.isFinite(i.amount) &&
        i.amount > 0 &&
        /^\d{4}-\d{2}-\d{2}$/.test(i.occurred_on)
    );

  if (validItems.length === 0) {
    return {
      importedCount: 0,
      createdCategoriesCount: 0,
      createdPaymentMethodsCount: 0,
      newlyTriggeredAlerts: [],
    };
  }

  const touchedMonths = new Set(validItems.map((i) => i.occurred_on.slice(0, 7)));

  if (supabase) {
    const [catRes, pmRes] = await Promise.all([
      supabase.from('categories').select('*').eq('user_id', auth.user.id),
      supabase.from('payment_methods').select('*').eq('user_id', auth.user.id),
    ]);
    if (catRes.error) throw new Error(catRes.error.message);

    const existingCats = (catRes.data || []).map((r) => normalizeCategory(r));
    const catMap = new Map<string, Category>();
    for (const c of existingCats) {
      catMap.set(`${c.name.trim().toLowerCase()}::${c.type}`, c);
    }

    const missingCatsToCreate: Array<{
      user_id: string;
      name: string;
      type: TransactionType;
      color: string;
      icon: string;
      default_budget: number;
    }> = [];

    let colorIdx = existingCats.length;
    for (const item of validItems) {
      const key = `${item.category_name.toLowerCase()}::${item.type}`;
      if (!catMap.has(key)) {
        const placeholder: Category = {
          id: '',
          name: item.category_name,
          type: item.type,
          color:
            item.type === 'income'
              ? '#16A34A'
              : IMPORT_COLOR_CYCLE[colorIdx % IMPORT_COLOR_CYCLE.length],
          icon: item.type === 'income' ? 'Briefcase' : 'Wallet',
          default_budget: 0,
        };
        colorIdx += 1;
        catMap.set(key, placeholder);
        missingCatsToCreate.push({
          user_id: auth.user.id,
          name: placeholder.name,
          type: placeholder.type,
          color: placeholder.color,
          icon: placeholder.icon,
          default_budget: 0,
        });
      }
    }

    let createdCategoriesCount = 0;
    if (missingCatsToCreate.length > 0) {
      const { data: createdRows, error: createErr } = await supabase
        .from('categories')
        .insert(missingCatsToCreate)
        .select('*');
      if (createErr) throw new Error(createErr.message);
      for (const row of createdRows || []) {
        const cat = normalizeCategory(row);
        catMap.set(`${cat.name.trim().toLowerCase()}::${cat.type}`, cat);
        createdCategoriesCount += 1;
      }
    }

    // Auto-create missing payment methods if payment_methods table exists
    let createdPaymentMethodsCount = 0;
    if (!pmRes.error) {
      const existingPmSet = new Set(
        (pmRes.data || []).map((r) => String(r.name).trim().toLowerCase())
      );
      const pmToInsert: Array<{ user_id: string; name: string }> = [];
      for (const item of validItems) {
        if (!item.payment_method) continue;
        const key = item.payment_method.toLowerCase();
        if (!existingPmSet.has(key)) {
          existingPmSet.add(key);
          pmToInsert.push({ user_id: auth.user.id, name: item.payment_method });
        }
      }
      if (pmToInsert.length > 0) {
        const { data: createdPms } = await supabase
          .from('payment_methods')
          .insert(pmToInsert)
          .select('id');
        createdPaymentMethodsCount = createdPms?.length || 0;
      }
    }

    const txRowsToInsert = validItems.map((item) => {
      const cat = catMap.get(`${item.category_name.toLowerCase()}::${item.type}`);
      if (!cat || !cat.id) {
        throw new Error(`Impossible de résoudre la catégorie « ${item.category_name} ».`);
      }
      return {
        user_id: auth.user.id,
        type: item.type,
        amount: item.amount,
        month_key: item.occurred_on.slice(0, 7),
        occurred_on: item.occurred_on,
        label: item.label,
        payment_method: item.payment_method,
        category_id: cat.id,
        recurring_rule_id: null,
      };
    });

    const INSERT_CHUNK_SIZE = 300;
    let useNoteFallback = false;
    for (let i = 0; i < txRowsToInsert.length; i += INSERT_CHUNK_SIZE) {
      const chunk = txRowsToInsert.slice(i, i + INSERT_CHUNK_SIZE);
      if (useNoteFallback) {
        const fallbackRows = chunk.map(({ payment_method, ...rest }) => ({
          ...rest,
          note: payment_method,
        }));
        const { error: retryErr } = await supabase.from('transactions').insert(fallbackRows);
        if (retryErr) throw new Error(retryErr.message);
        continue;
      }

      const { error: txErr } = await supabase.from('transactions').insert(chunk);
      if (txErr && isMissingColumnError(txErr, 'payment_method')) {
        useNoteFallback = true;
        const fallbackRows = chunk.map(({ payment_method, ...rest }) => ({
          ...rest,
          note: payment_method,
        }));
        const { error: retryErr } = await supabase.from('transactions').insert(fallbackRows);
        if (retryErr) throw new Error(retryErr.message);
      } else if (txErr) {
        throw new Error(txErr.message);
      }
    }

    const newlyTriggeredAlerts: BudgetAlert[] = [];
    const monthsList = Array.from(touchedMonths);
    const ALERT_BATCH_SIZE = 5;
    for (let i = 0; i < monthsList.length; i += ALERT_BATCH_SIZE) {
      const batch = monthsList.slice(i, i + ALERT_BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map((mk) => evaluateAlertsForMonth(mk, auth.user.id, supabase, null))
      );
      for (const alerts of batchResults) {
        newlyTriggeredAlerts.push(...alerts);
      }
    }

    return {
      importedCount: txRowsToInsert.length,
      createdCategoriesCount,
      createdPaymentMethodsCount,
      newlyTriggeredAlerts,
    };
  }

  // Local fallback
  const data = readLocalStore();
  const catMap = new Map<string, Category>();
  for (const c of data.categories) {
    catMap.set(`${c.name.trim().toLowerCase()}::${c.type}`, c);
  }
  const existingPmSet = new Set(
    data.paymentMethods.map((pm) => pm.name.trim().toLowerCase())
  );

  let createdCategoriesCount = 0;
  let createdPaymentMethodsCount = 0;
  let colorIdx = data.categories.length;

  for (const item of validItems) {
    const key = `${item.category_name.toLowerCase()}::${item.type}`;
    if (!catMap.has(key)) {
      const createdCat: Category = {
        id: crypto.randomUUID(),
        name: item.category_name,
        type: item.type,
        color:
          item.type === 'income'
            ? '#16A34A'
            : IMPORT_COLOR_CYCLE[colorIdx % IMPORT_COLOR_CYCLE.length],
        icon: item.type === 'income' ? 'Briefcase' : 'Wallet',
        default_budget: 0,
        created_at: new Date().toISOString(),
      };
      colorIdx += 1;
      data.categories.push(createdCat);
      catMap.set(key, createdCat);
      createdCategoriesCount += 1;
    }

    if (item.payment_method && !existingPmSet.has(item.payment_method.toLowerCase())) {
      existingPmSet.add(item.payment_method.toLowerCase());
      data.paymentMethods.push({
        id: crypto.randomUUID(),
        name: item.payment_method,
        created_at: new Date().toISOString(),
      });
      createdPaymentMethodsCount += 1;
    }

    const cat = catMap.get(key)!;
    data.transactions.push({
      id: crypto.randomUUID(),
      type: item.type,
      amount: item.amount,
      month_key: item.occurred_on.slice(0, 7),
      occurred_on: item.occurred_on,
      label: item.label,
      payment_method: item.payment_method,
      category_id: cat.id,
      recurring_rule_id: null,
      created_at: new Date().toISOString(),
    });
  }

  writeLocalStore(data);
  const newlyTriggeredAlerts: BudgetAlert[] = [];
  for (const mk of touchedMonths) {
    const alerts = await evaluateAlertsForMonth(mk, auth.user.id, null, data);
    newlyTriggeredAlerts.push(...alerts);
  }

  return {
    importedCount: validItems.length,
    createdCategoriesCount,
    createdPaymentMethodsCount,
    newlyTriggeredAlerts,
  };
}

export async function createPaymentMethod(
  auth: AuthContext,
  input: { name: string }
): Promise<PaymentMethod> {
  const cleanName = String(input.name || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez saisir un nom pour le moyen de paiement.');
  }

  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { data: existing, error: checkErr } = await supabase
      .from('payment_methods')
      .select('*')
      .eq('user_id', auth.user.id);
    if (checkErr) {
      if (isMissingTableError(checkErr)) {
        throw new Error(
          'Table payment_methods absente dans Supabase. Exécutez le script SQL dans Paramètres → Base Supabase.'
        );
      }
      throw new Error(checkErr.message);
    }
    const dup = (existing || []).find(
      (r) => String(r.name).trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      return normalizePaymentMethod(dup);
    }
    const { data, error } = await supabase
      .from('payment_methods')
      .insert({ user_id: auth.user.id, name: cleanName })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return normalizePaymentMethod(data);
  }

  const data = readLocalStore();
  const dup = data.paymentMethods.find(
    (pm) => pm.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) return dup;
  const created: PaymentMethod = {
    id: crypto.randomUUID(),
    name: cleanName,
    created_at: new Date().toISOString(),
  };
  data.paymentMethods.push(created);
  writeLocalStore(data);
  return created;
}

export async function updatePaymentMethod(
  auth: AuthContext,
  id: string,
  input: { name: string }
): Promise<PaymentMethod> {
  const cleanName = String(input.name || '').trim();
  if (!cleanName) {
    throw new Error('Veuillez saisir un nom pour le moyen de paiement.');
  }

  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { data: prev } = await supabase
      .from('payment_methods')
      .select('name')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .single();

    const { data, error } = await supabase
      .from('payment_methods')
      .update({ name: cleanName })
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (prev && String(prev.name) !== cleanName) {
      await supabase
        .from('transactions')
        .update({ payment_method: cleanName })
        .eq('user_id', auth.user.id)
        .eq('payment_method', String(prev.name));
    }
    return normalizePaymentMethod(data);
  }

  const data = readLocalStore();
  const idx = data.paymentMethods.findIndex((pm) => pm.id === id);
  if (idx === -1) throw new Error('Moyen de paiement introuvable.');
  const prevName = data.paymentMethods[idx].name;
  const updated: PaymentMethod = {
    ...data.paymentMethods[idx],
    name: cleanName,
  };
  data.paymentMethods[idx] = updated;
  if (prevName !== cleanName) {
    data.transactions = data.transactions.map((t) =>
      t.payment_method === prevName ? { ...t, payment_method: cleanName } : t
    );
  }
  writeLocalStore(data);
  return updated;
}

export async function deletePaymentMethod(auth: AuthContext, id: string): Promise<void> {
  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { error } = await supabase
      .from('payment_methods')
      .delete()
      .eq('id', id)
      .eq('user_id', auth.user.id);
    if (error) throw new Error(error.message);
    return;
  }
  const data = readLocalStore();
  data.paymentMethods = data.paymentMethods.filter((pm) => pm.id !== id);
  writeLocalStore(data);
}

export async function seedDefaultPaymentMethods(auth: AuthContext): Promise<number> {
  const result = await importPaymentMethods(auth, getDefaultFrenchPaymentMethods());
  return result.createdCount;
}

export async function importPaymentMethods(
  auth: AuthContext,
  items: Array<{ name: string }>
): Promise<{ createdCount: number; skippedCount: number }> {
  const validNames = items
    .map((i) => String(i.name || '').trim())
    .filter((name) => name.length > 0);
  if (validNames.length === 0) {
    return { createdCount: 0, skippedCount: 0 };
  }

  const { supabase } = await checkStorageStatus(auth.accessToken);
  if (supabase) {
    const { data: existingRows, error: fetchErr } = await supabase
      .from('payment_methods')
      .select('id, name')
      .eq('user_id', auth.user.id);
    if (fetchErr) {
      if (isMissingTableError(fetchErr)) {
        throw new Error(
          'Table payment_methods absente dans Supabase. Exécutez le script SQL mis à jour dans Paramètres → Base Supabase.'
        );
      }
      throw new Error(fetchErr.message);
    }

    const existingKeys = new Set(
      (existingRows || []).map((r) => String(r.name).trim().toLowerCase())
    );
    const toInsert: Array<{ user_id: string; name: string }> = [];
    let skippedCount = 0;

    for (const name of validNames) {
      const key = name.toLowerCase();
      if (existingKeys.has(key)) {
        skippedCount += 1;
        continue;
      }
      existingKeys.add(key);
      toInsert.push({ user_id: auth.user.id, name });
    }

    if (toInsert.length > 0) {
      const { error: insertErr } = await supabase.from('payment_methods').insert(toInsert);
      if (insertErr) throw new Error(insertErr.message);
    }
    return { createdCount: toInsert.length, skippedCount };
  }

  const data = readLocalStore();
  const existingKeys = new Set(data.paymentMethods.map((pm) => pm.name.trim().toLowerCase()));
  let createdCount = 0;
  let skippedCount = 0;

  for (const name of validNames) {
    const key = name.toLowerCase();
    if (existingKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    existingKeys.add(key);
    data.paymentMethods.push({
      id: crypto.randomUUID(),
      name,
      created_at: new Date().toISOString(),
    });
    createdCount += 1;
  }

  writeLocalStore(data);
  return { createdCount, skippedCount };
}

function buildMonthRange(startInput?: string, endInput?: string): {
  startMonth: string;
  endMonth: string;
  months: string[];
} {
  const defaultEnd = getCurrentMonthKey();
  const validStart = startInput && /^\d{4}-\d{2}$/.test(startInput) ? startInput : null;
  const validEnd = endInput && /^\d{4}-\d{2}$/.test(endInput) ? endInput : null;

  let endMonth = validEnd || defaultEnd;
  let startMonth = validStart || shiftMonthKey(endMonth, -5);

  if (startMonth > endMonth) {
    const tmp = startMonth;
    startMonth = endMonth;
    endMonth = tmp;
  }

  const months: string[] = [];
  let cursor = startMonth;
  while (cursor <= endMonth && months.length < 72) {
    months.push(cursor);
    cursor = shiftMonthKey(cursor, 1);
  }

  // Cap at 72 months keeping the most recent months in the selected range
  const capped = months.length > 72 ? months.slice(months.length - 72) : months;
  return {
    startMonth: capped[0],
    endMonth: capped[capped.length - 1],
    months: capped,
  };
}

export async function getComparativeReport(
  auth: AuthContext,
  startMonthInput?: string,
  endMonthInput?: string
): Promise<ComparativeReportPayload> {
  const { startMonth, endMonth, months } = buildMonthRange(startMonthInput, endMonthInput);
  const { supabase, status } = await checkStorageStatus(auth.accessToken);

  let categories: Category[] = [];
  let budgets: MonthlyBudget[] = [];
  let transactions: Array<{
    month_key: string;
    category_id: string;
    type: TransactionType;
    amount: number;
  }> = [];

  let priorBalanceCents = 0;

  if (supabase && !status.tablesMissing) {
    const [catRes, budRes, txRes, priorTxRes] = await Promise.all([
      supabase
        .from('categories')
        .select('*')
        .eq('user_id', auth.user.id)
        .order('created_at', { ascending: true }),
      fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
        supabase
          .from('monthly_budgets')
          .select('*')
          .eq('user_id', auth.user.id)
          .in('month_key', months)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
        supabase
          .from('transactions')
          .select('id, month_key, category_id, type, amount')
          .eq('user_id', auth.user.id)
          .in('month_key', months)
          .order('id', { ascending: true })
          .range(from, to)
      ),
      fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
        supabase
          .from('transactions')
          .select('id, type, amount')
          .eq('user_id', auth.user.id)
          .lt('month_key', startMonth)
          .order('id', { ascending: true })
          .range(from, to)
      ),
    ]);

    categories = (catRes.data || []).map((r) => normalizeCategory(r));
    budgets = (budRes.data || []).map((r) => normalizeBudget(r));
    transactions = (txRes.data || []).map((r) => ({
      month_key: String(r.month_key),
      category_id: String(r.category_id),
      type: r.type === 'income' ? 'income' : 'expense',
      amount: Number(r.amount || 0),
    }));
    for (const r of priorTxRes.data || []) {
      const cents = Math.round(Number(r.amount || 0) * 100);
      if (r.type === 'income') priorBalanceCents += cents;
      else priorBalanceCents -= cents;
    }
  } else if (!status.tablesMissing) {
    const local = readLocalStore();
    const monthSet = new Set(months);
    categories = local.categories;
    budgets = local.budgets.filter((b) => monthSet.has(b.month_key));
    transactions = local.transactions
      .filter((t) => monthSet.has(t.month_key))
      .map((t) => ({
        month_key: t.month_key,
        category_id: t.category_id,
        type: t.type,
        amount: t.amount,
      }));
    for (const t of local.transactions) {
      if (t.month_key < startMonth) {
        const cents = Math.round(t.amount * 100);
        if (t.type === 'income') priorBalanceCents += cents;
        else priorBalanceCents -= cents;
      }
    }
  }

  const budgetMap = new Map<string, number>();
  for (const b of budgets) {
    budgetMap.set(`${b.month_key}:${b.category_id}`, Math.round(b.limit_amount * 100));
  }

  const actualCatMap = new Map<string, number>();
  const monthActualTotals = new Map<string, { incomeCents: number; expenseCents: number }>();
  for (const mk of months) {
    monthActualTotals.set(mk, { incomeCents: 0, expenseCents: 0 });
  }

  for (const tx of transactions) {
    const cents = Math.round(tx.amount * 100);
    const catKey = `${tx.month_key}:${tx.category_id}:${tx.type}`;
    actualCatMap.set(catKey, (actualCatMap.get(catKey) || 0) + cents);

    const bucket = monthActualTotals.get(tx.month_key);
    if (bucket) {
      if (tx.type === 'income') bucket.incomeCents += cents;
      else bucket.expenseCents += cents;
    }
  }

  const monthPlannedTotals = new Map<string, { incomeCents: number; expenseCents: number }>();
  for (const mk of months) {
    monthPlannedTotals.set(mk, { incomeCents: 0, expenseCents: 0 });
  }

  const rows: ComparativeReportRow[] = categories.map((cat) => {
    const cells: Record<string, ComparativeReportCell> = {};
    let rowPlannedCents = 0;
    let rowActualCents = 0;

    for (const mk of months) {
      const explicitCents = budgetMap.get(`${mk}:${cat.id}`);
      const hasExplicitBudget = explicitCents !== undefined;
      const plannedCents = hasExplicitBudget
        ? explicitCents
        : Math.round((cat.default_budget || 0) * 100);
      const actualCents = actualCatMap.get(`${mk}:${cat.id}:${cat.type}`) || 0;

      cells[mk] = {
        planned: plannedCents / 100,
        actual: actualCents / 100,
        hasExplicitBudget,
      };

      rowPlannedCents += plannedCents;
      rowActualCents += actualCents;

      const monthPlannedBucket = monthPlannedTotals.get(mk)!;
      if (cat.type === 'income') monthPlannedBucket.incomeCents += plannedCents;
      else monthPlannedBucket.expenseCents += plannedCents;
    }

    return {
      category: cat,
      cells,
      totalPlanned: rowPlannedCents / 100,
      totalActual: rowActualCents / 100,
    };
  });

  let periodIncomePlannedCents = 0;
  let periodIncomeActualCents = 0;
  let periodExpensePlannedCents = 0;
  let periodExpenseActualCents = 0;

  const monthTotals: ComparativeReportMonthTotals[] = months.map((mk) => {
    const p = monthPlannedTotals.get(mk)!;
    const a = monthActualTotals.get(mk)!;
    periodIncomePlannedCents += p.incomeCents;
    periodIncomeActualCents += a.incomeCents;
    periodExpensePlannedCents += p.expenseCents;
    periodExpenseActualCents += a.expenseCents;

    return {
      month_key: mk,
      incomePlanned: p.incomeCents / 100,
      incomeActual: a.incomeCents / 100,
      expensePlanned: p.expenseCents / 100,
      expenseActual: a.expenseCents / 100,
      netPlanned: (p.incomeCents - p.expenseCents) / 100,
      netActual: (a.incomeCents - a.expenseCents) / 100,
    };
  });

  return {
    startMonth,
    endMonth,
    months,
    rows,
    monthTotals,
    priorRealBalance: priorBalanceCents / 100,
    periodTotals: {
      incomePlanned: periodIncomePlannedCents / 100,
      incomeActual: periodIncomeActualCents / 100,
      expensePlanned: periodExpensePlannedCents / 100,
      expenseActual: periodExpenseActualCents / 100,
      netPlanned: (periodIncomePlannedCents - periodExpensePlannedCents) / 100,
      netActual: (periodIncomeActualCents - periodExpenseActualCents) / 100,
    },
  };
}

export async function getReportJournal(
  auth: AuthContext,
  startMonthInput?: string,
  endMonthInput?: string
): Promise<ReportJournalPayload> {
  const { startMonth, endMonth, months } = buildMonthRange(startMonthInput, endMonthInput);
  const { supabase, status } = await checkStorageStatus(auth.accessToken);

  let transactions: Transaction[] = [];

  if (supabase && !status.tablesMissing) {
    const txRes = await fetchAllSupabasePages<Record<string, unknown>>((from, to) =>
      supabase
        .from('transactions')
        .select('*')
        .eq('user_id', auth.user.id)
        .in('month_key', months)
        .order('occurred_on', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)
    );
    if (txRes.error) {
      throw new Error(txRes.error.message);
    }
    transactions = (txRes.data || []).map((r) => normalizeTransaction(r));
  } else if (!status.tablesMissing) {
    const local = readLocalStore();
    const monthSet = new Set(months);
    transactions = local.transactions
      .filter((t) => monthSet.has(t.month_key))
      .sort((a, b) => {
        const byDate = b.occurred_on.localeCompare(a.occurred_on);
        if (byDate !== 0) return byDate;
        return (b.created_at || '').localeCompare(a.created_at || '');
      });
  }

  return {
    startMonth,
    endMonth,
    months,
    transactions,
  };
}


