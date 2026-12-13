'use client';

import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, CheckCircle2, LogOut, Loader2, AlertCircle, UserCheck } from 'lucide-react';
import { UserProfile } from '@/types/survey';
import {
  auth,
  googleProvider,
  signInWithPopup,
  signOut,
  isFirebaseConfigured,
} from '@/lib/firebase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile;
  onUpdateUser: (user: UserProfile) => void;
}

export default function AuthModal({
  isOpen,
  onClose,
  user,
  onUpdateUser,
}: AuthModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [name, setName] = useState(user.isAuthenticated ? user.name : '');
  const [email, setEmail] = useState(user.email || '');
  const [role, setRole] = useState<UserProfile['role']>(user.role || 'lead_surveyor');
  const [organization, setOrganization] = useState(user.organization || '');
  const [licenseId, setLicenseId] = useState(user.licenseId || '');

  useEffect(() => {
    if (isOpen) {
      setName(user.isAuthenticated ? user.name : '');
      setEmail(user.email || '');
      setRole(user.role || 'lead_surveyor');
      setOrganization(user.organization || '');
      setLicenseId(user.licenseId || '');
      setErrorMsg(null);
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    if (!isFirebaseConfigured || !auth) {
      setErrorMsg('Firebase Google Auth keys are not configured in .env. Use the Surveyor Profile form below for local mode.');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const fbUser = result.user;
      const newUser: UserProfile = {
        id: fbUser.uid,
        name: fbUser.displayName || name || 'Licensed Surveyor',
        email: fbUser.email || '',
        photoURL: fbUser.photoURL || undefined,
        role,
        organization: organization || 'GeoVerify Cadastral Unit',
        licenseId,
        authProvider: 'firebase_google',
        isAuthenticated: true,
      };
      localStorage.setItem('geoverify_user_profile_v1', JSON.stringify(newUser));
      onUpdateUser(newUser);
      setIsLoading(false);
      onClose();
    } catch (err: any) {
      setIsLoading(false);
      setErrorMsg(err?.message || 'Google sign-in was cancelled or failed.');
    }
  };

  const handleSaveLocalProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Please enter the Surveyor Name.');
      return;
    }
    const newUser: UserProfile = {
      id: user.id || `surveyor_${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      role,
      organization: organization.trim() || 'DILRMP Field Unit',
      licenseId: licenseId.trim(),
      authProvider: user.authProvider === 'firebase_google' ? 'firebase_google' : 'local_profile',
      isAuthenticated: true,
    };
    localStorage.setItem('geoverify_user_profile_v1', JSON.stringify(newUser));
    onUpdateUser(newUser);
    onClose();
  };

  const handleLogout = async () => {
    if (auth && user.authProvider === 'firebase_google') {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('Signout notice:', err);
      }
    }
    localStorage.removeItem('geoverify_user_profile_v1');
    onUpdateUser({
      id: '',
      name: 'Guest Surveyor',
      email: '',
      role: 'lead_surveyor',
      organization: '',
      licenseId: '',
      authProvider: 'local_profile',
      isAuthenticated: false,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[700] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 font-sans">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white">
              Surveyor Identity & Authentication
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-300 overflow-y-auto">
          {user.isAuthenticated && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-300 text-[11px] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="truncate">
                  Active: <strong>{user.name}</strong> (
                  {user.authProvider === 'firebase_google' ? 'Google Cloud' : 'Local Profile'})
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="px-2 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded-lg font-bold flex items-center gap-1 shrink-0"
              >
                <LogOut className="w-3 h-3" />
                <span>Sign Out</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-300 text-[11px] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveLocalProfile} className="space-y-3">
            <div>
              <label className="text-[10px] text-slate-400 font-mono block mb-1">
                SURVEYOR FULL NAME *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Zahid Hydri"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-slate-400 font-mono block mb-1">ROLE</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserProfile['role'])}
                  className="w-full px-2.5 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                >
                  <option value="lead_surveyor">Lead Surveyor</option>
                  <option value="field_technician">Field Technician</option>
                  <option value="gis_analyst">GIS Analyst</option>
                  <option value="revenue_officer">Revenue Officer</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-400 font-mono block mb-1">
                  SURVEYOR LICENSE / EMP ID
                </label>
                <input
                  type="text"
                  value={licenseId}
                  onChange={(e) => setLicenseId(e.target.value)}
                  placeholder="e.g. MH-NGP-2026-063"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 text-xs focus:outline-none focus:border-cyan-500 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-slate-400 font-mono block mb-1">
                  ORGANIZATION / DEPT
                </label>
                <input
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="e.g. Land Records / ACET GIS"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 font-mono block mb-1">
                  EMAIL (OPTIONAL)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="surveyor@dept.gov.in"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-slate-100 text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-lg"
            >
              <UserCheck className="w-4 h-4" />
              <span>Save Surveyor Profile</span>
            </button>
          </form>

          {isFirebaseConfigured && (
            <>
              <div className="relative flex py-1 items-center">
                <div className="flex-grow border-t border-slate-800" />
                <span className="flex-shrink mx-3 text-[10px] text-slate-500 font-mono">
                  OR CLOUD AUTH
                </span>
                <div className="flex-grow border-t border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition flex items-center justify-center space-x-2.5 shadow-lg"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#ffffff"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#ffffff"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                  </svg>
                )}
                <span>Continue with Google (Firebase)</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
