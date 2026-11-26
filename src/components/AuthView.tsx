import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Lock, Mail, ShieldCheck, User } from 'lucide-react';
import type { AuthUser, StorageStatus } from '../types.ts';

export interface RecoveryTokenState {
  accessToken?: string;
  tokenHash?: string;
  localToken?: string;
}

interface AuthViewProps {
  storageStatus: StorageStatus | null;
  recoveryToken?: RecoveryTokenState | null;
  recoveryError?: string | null;
  onClearRecoveryToken?: () => void;
  onClearRecoveryError?: () => void;
  onAuthenticated: (payload: {
    user: AuthUser;
    access_token: string;
    refresh_token?: string;
  }) => void;
  onContinueLocalDemo: () => void;
}

export function AuthView({
  storageStatus,
  recoveryToken = null,
  recoveryError = null,
  onClearRecoveryToken,
  onClearRecoveryError,
  onAuthenticated,
  onContinueLocalDemo,
}: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset_confirm'>(
    recoveryToken ? 'reset_confirm' : recoveryError ? 'forgot' : 'signin'
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localResetToken, setLocalResetToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(recoveryError || '');
  const [infoMessage, setInfoMessage] = useState('');

  const supabaseReady = Boolean(storageStatus?.supabaseConfigured);

  useEffect(() => {
    if (recoveryToken) {
      setMode('reset_confirm');
      setError('');
      setInfoMessage('');
      setPassword('');
      setConfirmPassword('');
      if (recoveryToken.localToken) {
        setLocalResetToken(recoveryToken.localToken);
      }
    }
  }, [recoveryToken]);

  useEffect(() => {
    if (recoveryError) {
      setMode('forgot');
      setError(recoveryError);
      setInfoMessage('');
    }
  }, [recoveryError]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (mode === 'forgot') {
      if (!email.trim() || !email.includes('@')) {
        setError('Veuillez saisir une adresse e-mail valide.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            redirectTo: window.location.origin,
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || "Impossible d'envoyer le lien de confirmation.");
        }
        if (body.mode === 'local' && body.localResetToken) {
          setLocalResetToken(body.localResetToken);
          setPassword('');
          setConfirmPassword('');
          setInfoMessage(body.message);
          setMode('reset_confirm');
        } else {
          setInfoMessage(
            body.message ||
              'Un e-mail de confirmation pour modifier votre mot de passe vient de vous être envoyé.'
          );
        }
      } catch (err) {
        setError((err as Error).message || 'Erreur lors de la demande.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'reset_confirm') {
      if (password.length < 6) {
        setError('Le nouveau mot de passe doit contenir au moins 6 caractères.');
        return;
      }
      if (password !== confirmPassword) {
        setError('La confirmation du mot de passe ne correspond pas.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await fetch('/api/auth/confirm-password-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            access_token: recoveryToken?.accessToken,
            token_hash: recoveryToken?.tokenHash,
            local_token: localResetToken || recoveryToken?.localToken,
            new_password: password,
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(body.error || 'Impossible de confirmer le changement de mot de passe.');
        }
        onClearRecoveryToken?.();
        setLocalResetToken('');
        setPassword('');
        setConfirmPassword('');
        setMode('signin');
        setInfoMessage(
          body.message ||
            'Votre nouveau mot de passe est confirmé. Vous pouvez maintenant vous connecter.'
        );
      } catch (err) {
        setError((err as Error).message || 'Erreur lors de la confirmation du mot de passe.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError('Veuillez saisir votre adresse e-mail et votre mot de passe.');
      return;
    }
    if (mode === 'signup' && password.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = mode === 'signin' ? '/api/auth/signin' : '/api/auth/signup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName: fullName.trim(),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Authentification impossible.');
      }

      if (body.needsEmailConfirmation) {
        setInfoMessage(
          body.message ||
            'Compte créé. Vérifiez votre boîte mail pour confirmer votre adresse puis connectez-vous.'
        );
        setMode('signin');
        return;
      }

      if (body.user && body.access_token) {
        onAuthenticated({
          user: body.user,
          access_token: body.access_token,
          refresh_token: body.refresh_token,
        });
      }
    } catch (err) {
      setError((err as Error).message || "Erreur lors de l'authentification.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col justify-center items-center p-4 sm:p-8">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Mon portefeuille
          </h1>
          <p className="text-sm text-slate-600">
            Gestion de budget mensuel par catégorie, suivi des flux et alertes de dépassement.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
          {(mode === 'signin' || mode === 'signup') ? (
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                }}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'signin'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                }}
                className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === 'signup'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Créer un compte
              </button>
            </div>
          ) : (
            <div className="space-y-2 border-b border-slate-100 pb-4">
              <button
                type="button"
                onClick={() => {
                  onClearRecoveryToken?.();
                  onClearRecoveryError?.();
                  setLocalResetToken('');
                  setMode('signin');
                  setError('');
                  setInfoMessage('');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Retour à la connexion
              </button>
              <h2 className="text-base font-semibold text-slate-900">
                {mode === 'forgot'
                  ? 'Modifier le mot de passe'
                  : 'Confirmation du nouveau mot de passe'}
              </h2>
              <p className="text-xs text-slate-500">
                {mode === 'forgot'
                  ? 'Saisissez votre adresse e-mail pour recevoir un lien de confirmation et définir un nouveau mot de passe.'
                  : 'Définissez et confirmez votre nouveau mot de passe pour finaliser la modification.'}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-fullname"
                  className="block text-xs font-medium text-slate-600 mb-1.5"
                >
                  Nom complet (optionnel)
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ex : Camille Martin"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                  />
                </div>
              </div>
            )}

            {mode !== 'reset_confirm' && (
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-600 mb-1.5"
                >
                  Adresse e-mail
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="vous@exemple.fr"
                    autoComplete="email"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                    required
                  />
                </div>
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-slate-600"
                  >
                    {mode === 'reset_confirm' ? 'Nouveau mot de passe' : 'Mot de passe'}
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setInfoMessage('');
                      }}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2"
                    >
                      Modifier le mot de passe ?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 caractères minimum"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                    required
                  />
                </div>
              </div>
            )}

            {mode === 'reset_confirm' && (
              <div>
                <label
                  htmlFor="auth-password-confirm"
                  className="block text-xs font-medium text-slate-600 mb-1.5"
                >
                  Confirmer le nouveau mot de passe
                </label>
                <div className="relative">
                  <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="auth-password-confirm"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Répétez le nouveau mot de passe"
                    autoComplete="new-password"
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
                    required
                  />
                </div>
              </div>
            )}

            {error && (
              <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                {error}
              </p>
            )}

            {infoMessage && (
              <div className="flex items-start gap-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            {mode === 'forgot' && supabaseReady && (infoMessage || error) && (
              <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-1 leading-relaxed">
                <p className="font-medium text-slate-800">
                  Le lien reçu renvoie vers <code className="font-mono">localhost:3000</code> ?
                </p>
                <p>
                  Dans votre tableau de bord Supabase (<span className="font-medium">Authentication → URL Configuration</span>), définissez l&apos;adresse ci-dessous comme <span className="font-medium">Site URL</span> et ajoutez-la dans <span className="font-medium">Redirect URLs</span> :
                </p>
                <p className="font-mono text-[10px] text-slate-800 bg-white border border-slate-200 rounded px-2 py-1 break-all select-all">
                  {typeof window !== 'undefined' ? window.location.origin : ''}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              <span>
                {submitting
                  ? 'Traitement en cours...'
                  : mode === 'signin'
                  ? 'Accéder à mon portefeuille'
                  : mode === 'signup'
                  ? 'Créer mon compte'
                  : mode === 'forgot'
                  ? 'Envoyer le lien de confirmation'
                  : 'Confirmer le changement de mot de passe'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {!supabaseReady && (mode === 'signin' || mode === 'signup') && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <p className="text-xs text-slate-500 leading-relaxed">
                Supabase n&apos;est pas encore configuré dans vos variables d&apos;environnement serveur. Vous pouvez tester l&apos;application dès maintenant en mode local.
              </p>
              <button
                type="button"
                onClick={onContinueLocalDemo}
                className="w-full px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Continuer en mode local sans compte Supabase
              </button>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-500">
          {supabaseReady
            ? 'Authentification sécurisée via Supabase Auth'
            : 'Mode local actif · Ajoutez SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY dans Secrets pour activer Supabase Auth'}
        </p>
      </div>
    </div>
  );
}

