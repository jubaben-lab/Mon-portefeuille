import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import type { AuthUser } from '../types.ts';

interface AccountViewProps {
  user: AuthUser;
  onUpdateProfile: (payload: {
    full_name: string;
    email: string;
    phone: string;
    city: string;
    avatar_url?: string;
  }) => Promise<{ emailConfirmationRequired?: boolean }>;
  onChangePassword: (payload: {
    current_password: string;
    new_password: string;
  }) => Promise<string>;
  onRequestPasswordResetEmail: () => Promise<string>;
  onDeleteAccount: (payload: {
    confirmation: string;
    current_password: string;
  }) => Promise<void>;
}

function getInitials(user: AuthUser): string {
  const source = (user.full_name || user.email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

async function resizeAvatarImage(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error("Impossible de lire l'image sélectionnée."));
    reader.readAsDataURL(file);
  });

  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Traitement image indisponible.'));
        return;
      }
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => reject(new Error("Le fichier choisi n'est pas une image valide."));
    img.src = dataUrl;
  });
}

export function AccountView({
  user,
  onUpdateProfile,
  onChangePassword,
  onRequestPasswordResetEmail,
  onDeleteAccount,
}: AccountViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState(user.full_name || '');
  const [email, setEmail] = useState(user.email || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [city, setCity] = useState(user.city || '');
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [avatarError, setAvatarError] = useState('');

  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteSaving, setDeleteSaving] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    setFullName(user.full_name || '');
    setEmail(user.email || '');
    setPhone(user.phone || '');
    setCity(user.city || '');
  }, [user]);

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setAvatarError('Veuillez sélectionner une image PNG, JPG ou WebP.');
      return;
    }

    setAvatarSaving(true);
    setAvatarError('');
    try {
      const resized = await resizeAvatarImage(file);
      await onUpdateProfile({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        avatar_url: resized,
      });
    } catch (err) {
      setAvatarError((err as Error).message || 'Impossible de mettre à jour la photo de profil.');
    } finally {
      setAvatarSaving(false);
    }
  }

  async function handleRemoveAvatar() {
    setAvatarSaving(true);
    setAvatarError('');
    try {
      await onUpdateProfile({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        avatar_url: '',
      });
    } catch (err) {
      setAvatarError((err as Error).message || 'Impossible de supprimer la photo.');
    } finally {
      setAvatarSaving(false);
    }
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    if (!email.trim() || !email.includes('@')) {
      setProfileError('Veuillez saisir une adresse e-mail valide.');
      return;
    }

    setProfileSaving(true);
    try {
      const res = await onUpdateProfile({
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
      });
      setProfileSuccess(
        res.emailConfirmationRequired
          ? 'Informations mises à jour. Un e-mail de confirmation a été envoyé pour valider la nouvelle adresse e-mail.'
          : 'Informations personnelles enregistrées.'
      );
    } catch (err) {
      setProfileError((err as Error).message || 'Impossible de sauvegarder vos informations.');
    } finally {
      setProfileSaving(false);
    }
  }

  function handleRequestPasswordConfirmation(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (user.id === 'local-demo') {
      setPasswordError(
        'Le compte de démonstration local ne dispose pas de mot de passe. Créez un compte dédié pour activer cette option.'
      );
      return;
    }
    if (!currentPassword) {
      setPasswordError('Veuillez saisir votre mot de passe actuel.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Le nouveau mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('La confirmation du nouveau mot de passe ne correspond pas.');
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError('Le nouveau mot de passe doit être différent de l’actuel.');
      return;
    }

    setConfirmModalOpen(true);
  }

  async function handleConfirmPasswordChange() {
    setPasswordSaving(true);
    setPasswordError('');
    try {
      const msg = await onChangePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setConfirmModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess(msg);
    } catch (err) {
      setConfirmModalOpen(false);
      setPasswordError((err as Error).message || 'Impossible de modifier le mot de passe.');
    } finally {
      setPasswordSaving(false);
    }
  }

  async function handleSendResetEmail() {
    setSendingResetEmail(true);
    setPasswordError('');
    setPasswordSuccess('');
    try {
      const msg = await onRequestPasswordResetEmail();
      setPasswordSuccess(msg);
    } catch (err) {
      setPasswordError((err as Error).message || "Impossible d'envoyer l'e-mail de confirmation.");
    } finally {
      setSendingResetEmail(false);
    }
  }

  async function handleConfirmDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteError('');
    if (deleteConfirmText.trim().toUpperCase() !== 'SUPPRIMER') {
      setDeleteError('Veuillez saisir exactement SUPPRIMER pour confirmer.');
      return;
    }
    if (user.id !== 'local-demo' && !deletePassword) {
      setDeleteError('Veuillez saisir votre mot de passe actuel pour confirmer la suppression.');
      return;
    }

    setDeleteSaving(true);
    try {
      await onDeleteAccount({
        confirmation: deleteConfirmText.trim(),
        current_password: deletePassword,
      });
    } catch (err) {
      setDeleteError((err as Error).message || 'Impossible de supprimer le compte.');
      setDeleteSaving(false);
    }
  }

  const passwordsMatch = Boolean(newPassword) && newPassword === confirmNewPassword;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Compte & Profil</h2>
        <p className="text-xs text-slate-500 mt-1">
          Personnalisez votre photo de profil, vos coordonnées, la sécurité du mot de passe et les options du compte.
        </p>
      </div>

      {/* 1. Profile Photo Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.full_name || user.email}
                className="w-20 h-20 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-slate-900 text-white text-xl font-semibold flex items-center justify-center shrink-0">
                {getInitials(user)}
              </div>
            )}

            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {user.full_name || user.email}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
              <p className="text-[11px] text-slate-400 mt-1">
                {user.mode === 'supabase' ? 'Compte synchronisé Supabase' : 'Compte local'} · Formats PNG, JPG ou WebP
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleAvatarChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarSaving}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              {avatarSaving
                ? 'Enregistrement...'
                : user.avatar_url
                ? 'Changer la photo'
                : 'Ajouter une photo'}
            </button>
            {user.avatar_url && (
              <button
                type="button"
                disabled={avatarSaving}
                onClick={handleRemoveAvatar}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                Supprimer la photo
              </button>
            )}
          </div>
        </div>

        {avatarError && (
          <p className="mt-4 text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
            {avatarError}
          </p>
        )}
      </section>

      {/* 2. Personal Information Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Informations personnelles</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Mettez à jour votre identité et vos coordonnées associées au portefeuille.
          </p>
        </div>

        <form onSubmit={handleProfileSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-fullname" className="block text-xs font-medium text-slate-600 mb-1.5">
                Nom complet
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex : Camille Martin"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="acc-email" className="block text-xs font-medium text-slate-600 mb-1.5">
                Adresse e-mail
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="acc-phone" className="block text-xs font-medium text-slate-600 mb-1.5">
                Téléphone
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex : +33 6 12 34 56 78"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="acc-city" className="block text-xs font-medium text-slate-600 mb-1.5">
                Ville / Pays
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Ex : Lyon, France"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          {profileError && (
            <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {profileError}
            </p>
          )}

          {profileSuccess && (
            <div className="flex items-start gap-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>{profileSuccess}</span>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={profileSaving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {profileSaving ? 'Enregistrement...' : 'Enregistrer les informations'}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Security & Password Change with Confirmation */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-slate-700" />
              Modification du mot de passe
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Vérification du mot de passe actuel et confirmation explicite requise avant validation.
            </p>
          </div>

          {user.mode === 'supabase' && (
            <button
              type="button"
              disabled={sendingResetEmail}
              onClick={handleSendResetEmail}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap self-start sm:self-auto"
            >
              {sendingResetEmail
                ? 'Envoi en cours...'
                : 'Recevoir un lien de confirmation par e-mail'}
            </button>
          )}
        </div>

        <form onSubmit={handleRequestPasswordConfirmation} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="acc-cur-pwd" className="block text-xs font-medium text-slate-600 mb-1.5">
                Mot de passe actuel
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-cur-pwd"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="acc-new-pwd" className="block text-xs font-medium text-slate-600 mb-1.5">
                Nouveau mot de passe
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-new-pwd"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="6 caractères min."
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="acc-confirm-pwd" className="block text-xs font-medium text-slate-600 mb-1.5">
                Confirmer le nouveau mot de passe
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="acc-confirm-pwd"
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Répétez le mot de passe"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          {newPassword && confirmNewPassword && (
            <p
              className={`text-xs font-medium ${
                passwordsMatch ? 'text-[#16A34A]' : 'text-[#DC2626]'
              }`}
            >
              {passwordsMatch
                ? 'Les deux mots de passe correspondent.'
                : 'Les deux mots de passe ne correspondent pas encore.'}
            </p>
          )}

          {passwordError && (
            <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
              {passwordError}
            </p>
          )}

          {passwordSuccess && (
            <div className="flex items-start gap-2 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>{passwordSuccess}</span>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <button
              type="submit"
              disabled={passwordSaving}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Modifier le mot de passe
            </button>
          </div>
        </form>
      </section>

      {/* 4. Danger Zone: Account Deletion */}
      <section className="bg-white border border-red-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">Supprimer le compte</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Cette action supprime définitivement votre compte ainsi que toutes vos catégories, budgets, opérations, récurrences et moyens de paiement.
              </p>
            </div>
          </div>

          {!deleteOpen && (
            <button
              type="button"
              onClick={() => {
                setDeleteOpen(true);
                setDeleteError('');
                setDeleteConfirmText('');
                setDeletePassword('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#DC2626] bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Supprimer mon compte
            </button>
          )}
        </div>

        {deleteOpen && (
          <form onSubmit={handleConfirmDeleteAccount} className="pt-4 border-t border-red-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="acc-del-confirm" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Saisissez <span className="font-mono font-semibold text-[#DC2626]">SUPPRIMER</span> pour confirmer
                </label>
                <input
                  id="acc-del-confirm"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="SUPPRIMER"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-red-200 rounded-lg focus:outline-none focus:border-[#DC2626]"
                  required
                />
              </div>

              {user.id !== 'local-demo' && (
                <div>
                  <label htmlFor="acc-del-pwd" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Mot de passe actuel
                  </label>
                  <input
                    id="acc-del-pwd"
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-red-200 rounded-lg focus:outline-none focus:border-[#DC2626]"
                    required
                  />
                </div>
              )}
            </div>

            {deleteError && (
              <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3.5 py-2">
                {deleteError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={deleteSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors"
              >
                {deleteSaving ? 'Suppression...' : 'Confirmer la suppression définitive'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Password Change Explicit Confirmation Modal */}
      {confirmModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwd-confirm-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-slate-900" />
              <h3 id="pwd-confirm-title" className="text-base font-semibold text-slate-900">
                Confirmer le changement de mot de passe
              </h3>
            </div>

            <div className="p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
              <p>
                Vous êtes sur le point de mettre à jour le mot de passe du compte{' '}
                <strong className="text-slate-900">{user.email}</strong>.
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1">
                <p className="font-medium text-slate-900">Vérifications effectuées :</p>
                <p>· Mot de passe actuel renseigné pour contrôle serveur</p>
                <p>· Nouveau mot de passe validé par double saisie</p>
              </div>
              <p>Confirmez-vous l&apos;application immédiate de ce nouveau mot de passe ?</p>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2 bg-white">
              <button
                type="button"
                disabled={passwordSaving}
                onClick={() => setConfirmModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={passwordSaving}
                onClick={handleConfirmPasswordChange}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg"
              >
                {passwordSaving ? 'Confirmation en cours...' : 'Confirmer la modification'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
