import type { BudgetAlert } from '../types.ts';
import { formatEUR } from './format.ts';

export type BrowserPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export function getBrowserNotificationPermission(): BrowserPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return window.Notification.permission || 'denied';
  }
}

export function fireBrowserBudgetNotification(alert: BudgetAlert): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }
  const catLabel = alert.category_name || 'Catégorie';
  const title =
    alert.threshold >= 100
      ? `Budget dépassé : ${catLabel}`
      : `Vigilance 80 % : ${catLabel}`;
  const body =
    alert.threshold >= 100
      ? `Dépenses de ${formatEUR(alert.spent_amount)} pour un plafond de ${formatEUR(alert.limit_amount)}.`
      : `Vous avez consommé ${formatEUR(alert.spent_amount)} sur ${formatEUR(alert.limit_amount)} prévus ce mois-ci.`;

  try {
    new window.Notification(title, {
      body,
      tag: `cadence-${alert.month_key}-${alert.category_id}-${alert.threshold}`,
    });
    return true;
  } catch {
    return false;
  }
}

export function fireTestBrowserNotification(): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (window.Notification.permission !== 'granted') {
    return false;
  }
  try {
    new window.Notification('Mon portefeuille — Test de notification', {
      body: 'Les alertes de dépassement à 80 % et 100 % sont bien actives sur ce navigateur.',
    });
    return true;
  } catch {
    return false;
  }
}
