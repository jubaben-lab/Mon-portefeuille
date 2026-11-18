import type { TransactionType } from '../types.ts';

export interface ParsedCategoryImport {
  name: string;
  type: TransactionType;
  default_budget: number;
  color?: string;
  icon?: string;
}

export interface ParsedPaymentMethodImport {
  name: string;
}

export interface ParsedTransactionImport {
  occurred_on: string;
  label: string;
  amount: number;
  type: TransactionType;
  category_name: string;
  payment_method: string;
}

export interface ParseResult<T> {
  items: T[];
  warnings: string[];
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function detectDelimiter(headerLine: string): string {
  const counts = [
    { d: ';', c: (headerLine.match(/;/g) || []).length },
    { d: ',', c: (headerLine.match(/,/g) || []).length },
    { d: '\t', c: (headerLine.match(/\t/g) || []).length },
  ].sort((a, b) => b.c - a.c);
  return counts[0].c > 0 ? counts[0].d : ';';
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsvRows(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(normalizeHeaderKey);

  return lines.slice(1).map((line) => {
    const values = splitCsvLine(line, delimiter);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) row[h] = values[idx] ?? '';
    });
    return row;
  });
}

function parseTypeValue(raw: unknown, amountHint?: number): TransactionType {
  const val = String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    ['income', 'recette', 'recettes', 'revenu', 'revenus', 'credit', 'entree'].includes(val)
  ) {
    return 'income';
  }
  if (
    ['expense', 'depense', 'depenses', 'debit', 'sortie', 'charge'].includes(val)
  ) {
    return 'expense';
  }
  if (typeof amountHint === 'number' && amountHint > 0 && val === '') {
    return 'expense';
  }
  return 'expense';
}

function parseAmountValue(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const str = String(raw || '')
    .replace(/[\s\u00A0€]/g, '')
    .replace(/eur/gi, '')
    .trim();
  if (!str) return NaN;

  // Handle French format 1.234,56 or 42,50
  let normalized = str;
  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

function parseDateIso(raw: unknown): string | null {
  const str = String(raw || '').trim();
  if (!str) return null;

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const frMatch = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (frMatch) {
    const [, d, m, y] = frMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return null;
}

function pickField(row: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return row[k];
    }
  }
  return '';
}

function normalizeObjectKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[normalizeHeaderKey(k)] = v;
  }
  return out;
}

export function parseCategoriesInput(rawText: string): ParseResult<ParsedCategoryImport> {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return { items: [], warnings: [] };

  let rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.categories)
        ? parsed.categories
        : [parsed];
      rows = arr
        .filter((x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        .map(normalizeObjectKeys);
    } catch {
      return { items: [], warnings: ['Format JSON invalide pour les catégories.'] };
    }
  } else {
    rows = parseCsvRows(trimmed);
  }

  if (rows.length === 0) {
    return {
      items: [],
      warnings: ['Aucune ligne détectée. Vérifiez les en-têtes CSV (ex : nom;type;budget).'],
    };
  }

  const items: ParsedCategoryImport[] = [];
  rows.forEach((row, index) => {
    const name = String(
      pickField(row, ['nom', 'name', 'categorie', 'category', 'libelle', 'intitule'])
    ).trim();
    if (!name) {
      warnings.push(`Ligne ${index + 2} ignorée : nom de catégorie manquant.`);
      return;
    }
    const rawType = pickField(row, ['type', 'flux', 'nature', 'sens']);
    const type = parseTypeValue(rawType);
    const rawBudget = pickField(row, [
      'budget',
      'default_budget',
      'budget_mensuel',
      'plafond',
      'enveloppe',
      'limite',
    ]);
    const parsedBudget = rawBudget !== '' ? Math.max(0, parseAmountValue(rawBudget) || 0) : 0;
    const color = String(pickField(row, ['couleur', 'color', 'hex'])).trim();
    const icon = String(pickField(row, ['icone', 'icon'])).trim();

    items.push({
      name,
      type,
      default_budget: Math.round(parsedBudget * 100) / 100,
      color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : undefined,
      icon: icon || undefined,
    });
  });

  return { items, warnings };
}

export function parsePaymentMethodsInput(rawText: string): ParseResult<ParsedPaymentMethodImport> {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return { items: [], warnings: [] };

  const warnings: string[] = [];
  const items: ParsedPaymentMethodImport[] = [];
  const seen = new Set<string>();

  const pushName = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ name: clean });
  };

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.payment_methods)
        ? parsed.payment_methods
        : Array.isArray(parsed?.moyens_de_paiement)
        ? parsed.moyens_de_paiement
        : Array.isArray(parsed?.moyens)
        ? parsed.moyens
        : [parsed];

      arr.forEach((entry: unknown, index: number) => {
        if (typeof entry === 'string') {
          pushName(entry);
          return;
        }
        if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
          const normalized = normalizeObjectKeys(entry as Record<string, unknown>);
          const name = String(
            pickField(normalized, [
              'nom',
              'name',
              'moyen',
              'moyen_de_paiement',
              'moyen_paiement',
              'payment_method',
              'mode',
              'libelle',
            ])
          ).trim();
          if (!name) {
            warnings.push(`Élément ${index + 1} ignoré : nom du moyen de paiement manquant.`);
            return;
          }
          pushName(name);
        }
      });
    } catch {
      return { items: [], warnings: ['Format JSON invalide pour les moyens de paiement.'] };
    }
    return { items, warnings };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { items: [], warnings: [] };

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = splitCsvLine(lines[0], delimiter).map(normalizeHeaderKey);
  const headerKeys = [
    'nom',
    'name',
    'moyen',
    'moyen_de_paiement',
    'moyen_paiement',
    'payment_method',
    'mode',
    'mode_de_paiement',
    'libelle',
  ];
  const hasHeader = firstCells.some((cell) => headerKeys.includes(cell));

  if (hasHeader && lines.length >= 2) {
    const rows = parseCsvRows(trimmed);
    rows.forEach((row, index) => {
      const name = String(pickField(row, headerKeys)).trim();
      if (!name) {
        warnings.push(`Ligne ${index + 2} ignorée : nom manquant.`);
        return;
      }
      pushName(name);
    });
  } else {
    // Allow simple one-per-line list without header
    lines.forEach((line, index) => {
      if (index === 0 && headerKeys.includes(normalizeHeaderKey(line))) return;
      const cells = splitCsvLine(line, delimiter);
      const name = (cells[0] || '').trim();
      if (name) pushName(name);
    });
  }

  if (items.length === 0 && warnings.length === 0) {
    warnings.push('Aucun moyen de paiement détecté.');
  }

  return { items, warnings };
}

export function parseTransactionsInput(rawText: string): ParseResult<ParsedTransactionImport> {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return { items: [], warnings: [] };

  let rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr: unknown[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.transactions)
        ? parsed.transactions
        : [parsed];
      rows = arr
        .filter((x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        .map(normalizeObjectKeys);
    } catch {
      return { items: [], warnings: ['Format JSON invalide pour les transactions.'] };
    }
  } else {
    rows = parseCsvRows(trimmed);
  }

  if (rows.length === 0) {
    return {
      items: [],
      warnings: [
        'Aucune ligne détectée. Vérifiez les en-têtes CSV (ex : date;libelle;montant;type;categorie).',
      ],
    };
  }

  // Detect if file uses signed amounts (some negative and some positive without explicit type column)
  const hasAnyNegative = rows.some((r) => {
    const amt = parseAmountValue(pickField(r, ['montant', 'amount', 'valeur', 'prix', 'somme']));
    return Number.isFinite(amt) && amt < 0;
  });

  const items: ParsedTransactionImport[] = [];
  rows.forEach((row, index) => {
    const rawDate = pickField(row, ['date', 'occurred_on', 'date_operation', 'jour']);
    const occurred_on = parseDateIso(rawDate);
    if (!occurred_on) {
      warnings.push(`Ligne ${index + 2} ignorée : date invalide (« ${String(rawDate)} »).`);
      return;
    }

    const label = String(
      pickField(row, ['libelle', 'label', 'description', 'intitule', 'titre', 'nom'])
    ).trim();
    if (!label) {
      warnings.push(`Ligne ${index + 2} ignorée : libellé manquant.`);
      return;
    }

    const rawAmount = pickField(row, ['montant', 'amount', 'valeur', 'prix', 'somme']);
    const signedAmount = parseAmountValue(rawAmount);
    if (!Number.isFinite(signedAmount) || signedAmount === 0) {
      warnings.push(`Ligne ${index + 2} ignorée : montant invalide (« ${String(rawAmount)} »).`);
      return;
    }

    const rawType = pickField(row, ['type', 'flux', 'nature', 'sens']);
    let type: TransactionType;
    if (String(rawType).trim() !== '') {
      type = parseTypeValue(rawType);
    } else if (hasAnyNegative) {
      type = signedAmount < 0 ? 'expense' : 'income';
    } else {
      type = 'expense';
    }

    const category_name =
      String(
        pickField(row, ['categorie', 'category', 'category_name', 'poste', 'enveloppe'])
      ).trim() || 'Divers';
    const payment_method = String(
      pickField(row, [
        'moyen_de_paiement',
        'moyen_paiement',
        'moyen',
        'paiement',
        'payment_method',
        'mode_de_paiement',
        'mode_paiement',
        'mode',
        'reglement',
        'note',
        'notes',
      ])
    ).trim();

    items.push({
      occurred_on,
      label,
      amount: Math.round(Math.abs(signedAmount) * 100) / 100,
      type,
      category_name,
      payment_method,
    });
  });

  return { items, warnings };
}

export function downloadCsvTemplate(kind: 'categories' | 'transactions' | 'payment_methods') {
  const filename =
    kind === 'categories'
      ? 'modele_categories.csv'
      : kind === 'payment_methods'
      ? 'modele_moyens_paiement.csv'
      : 'modele_transactions.csv';
  const content =
    kind === 'categories'
      ? '\uFEFFnom;type;budget;couleur\nÉpargne vacances;depense;250;#1D4ED8\nCourses bio;depense;180;#0F766E\nPrime annuelle;recette;150;#16A34A\n'
      : kind === 'payment_methods'
      ? '\uFEFFnom\nCarte bancaire\nVirement bancaire\nPrélèvement automatique\nEspèces\nChèque\nPayPal\n'
      : '\uFEFFdate;libelle;montant;type;categorie;moyen_de_paiement\n14/11/2026;Marché hebdomadaire;48,50;depense;Alimentation;Carte bancaire\n15/11/2026;Remboursement mutuelle;35,00;recette;Santé & Bien-être;Virement bancaire\n16/11/2026;Billet TGV;69,00;depense;Transports;Carte bancaire\n';

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
