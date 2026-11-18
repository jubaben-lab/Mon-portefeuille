import React from 'react';
import {
  ArrowLeftRight,
  Banknote,
  BookOpen,
  Briefcase,
  Car,
  Coffee,
  Coins,
  CreditCard,
  Euro,
  FileText,
  Gift,
  Globe,
  HeartPulse,
  Home,
  Landmark,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  ShoppingBag,
  Smartphone,
  Ticket,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';

export interface CategoryIconOption {
  key: string;
  label: string;
  Component: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

export const CATEGORY_ICONS: CategoryIconOption[] = [
  { key: 'Home', label: 'Logement', Component: Home },
  { key: 'Utensils', label: 'Alimentation', Component: Utensils },
  { key: 'Car', label: 'Transport', Component: Car },
  { key: 'Coffee', label: 'Loisirs', Component: Coffee },
  { key: 'HeartPulse', label: 'Santé', Component: HeartPulse },
  { key: 'Smartphone', label: 'Télécom', Component: Smartphone },
  { key: 'ShoppingBag', label: 'Achats', Component: ShoppingBag },
  { key: 'Zap', label: 'Énergie', Component: Zap },
  { key: 'Plane', label: 'Voyages', Component: Plane },
  { key: 'BookOpen', label: 'Éducation', Component: BookOpen },
  { key: 'Briefcase', label: 'Salaire', Component: Briefcase },
  { key: 'TrendingUp', label: 'Investissement', Component: TrendingUp },
  { key: 'PiggyBank', label: 'Épargne', Component: PiggyBank },
  { key: 'Gift', label: 'Cadeaux', Component: Gift },
  { key: 'Receipt', label: 'Factures', Component: Receipt },
  { key: 'Wallet', label: 'Général', Component: Wallet },
];

export const CATEGORY_COLORS: { hex: string; label: string }[] = [
  { hex: '#1E293B', label: 'Ardoise' },
  { hex: '#0F766E', label: 'Sarcelle' },
  { hex: '#1D4ED8', label: 'Cobalt' },
  { hex: '#7C3AED', label: 'Prune' },
  { hex: '#BE123C', label: 'Grenat' },
  { hex: '#16A34A', label: 'Émeraude' },
  { hex: '#059669', label: 'Sauge' },
  { hex: '#B45309', label: 'Ocre' },
  { hex: '#475569', label: 'Gris Acier' },
];

export function CategoryIcon({
  iconKey,
  className = 'w-4 h-4',
  style,
}: {
  iconKey: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const found = CATEGORY_ICONS.find((item) => item.key === iconKey) || CATEGORY_ICONS[15];
  const IconComp = found.Component;
  return <IconComp className={className} style={style} />;
}

export interface PaymentMethodIconMeta {
  Component: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  color: string;
  label: string;
}

const PAYMENT_METHOD_RULES: Array<{
  keywords: string[];
  Component: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  color: string;
  label: string;
}> = [
  {
    keywords: [
      'ticket',
      'resto',
      'restaurant',
      'swile',
      'edenred',
      'sodexo',
      'dejeuner',
      'cadeau',
      "bon d'achat",
      'bon achat',
      'chèque cadeau',
      'cheque cadeau',
    ],
    Component: Ticket,
    color: '#B45309',
    label: 'Titre / Bon',
  },
  {
    keywords: [
      'mobile',
      'apple pay',
      'google pay',
      'samsung pay',
      'nfc',
      'sans contact',
      'lydia',
      'paylib',
      'wero',
      'sumup',
      'smartphone',
      'telephone',
    ],
    Component: Smartphone,
    color: '#0F766E',
    label: 'Paiement mobile',
  },
  {
    keywords: ['paypal', 'stripe', 'klarna', 'alma', 'en ligne', 'internet', 'e-carte', 'ecarte', 'web'],
    Component: Globe,
    color: '#1D4ED8',
    label: 'Paiement en ligne',
  },
  {
    keywords: ['prelevement', 'mandat', 'domiciliation', 'automatique', 'recurrent'],
    Component: Repeat,
    color: '#7C3AED',
    label: 'Prélèvement',
  },
  {
    keywords: ['virement', 'sepa', 'transfert', 'transfer'],
    Component: ArrowLeftRight,
    color: '#1D4ED8',
    label: 'Virement',
  },
  {
    keywords: ['espece', 'cash', 'liquide', 'billet', 'monnaie', 'piece'],
    Component: Banknote,
    color: '#16A34A',
    label: 'Espèces',
  },
  {
    keywords: ['cheque', 'chequier'],
    Component: FileText,
    color: '#475569',
    label: 'Chèque',
  },
  {
    keywords: ['crypto', 'bitcoin', 'btc', 'eth', 'ethereum', 'usdc', 'usdt', 'binance', 'coinbase'],
    Component: Coins,
    color: '#B45309',
    label: 'Crypto',
  },
  {
    keywords: [
      'carte',
      'cb',
      'visa',
      'mastercard',
      'amex',
      'american express',
      'debit',
      'credit',
      'revolut',
      'n26',
      'bourso',
      'fortuneo',
    ],
    Component: CreditCard,
    color: '#0F172A',
    label: 'Carte bancaire',
  },
  {
    keywords: ['banque', 'bancaire', 'compte', 'rib', 'iban', 'livret'],
    Component: Landmark,
    color: '#334155',
    label: 'Compte bancaire',
  },
  {
    keywords: ['portefeuille', 'wallet', 'cagnotte', 'avoir', 'solde'],
    Component: Wallet,
    color: '#475569',
    label: 'Portefeuille',
  },
];

export function getPaymentMethodIconMeta(name: string): PaymentMethodIconMeta {
  const normalized = String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!normalized) {
    return { Component: Euro, color: '#64748B', label: 'Moyen de paiement' };
  }

  for (const rule of PAYMENT_METHOD_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return {
        Component: rule.Component,
        color: rule.color,
        label: rule.label,
      };
    }
  }

  return { Component: Euro, color: '#64748B', label: 'Moyen de paiement' };
}

export function PaymentMethodIcon({
  name,
  className = 'w-4 h-4',
}: {
  name: string;
  className?: string;
}) {
  const { Component, color } = getPaymentMethodIconMeta(name);
  return <Component className={className} style={{ color }} />;
}

