import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { LogIn, LogOut } from 'lucide-react';
import { logOut, signInWithGoogle } from '../lib/firebase';

interface AuthButtonProps {
  user: User | null;
}

export const AuthButton: React.FC<AuthButtonProps> = ({ user }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await logOut();
    } catch {
      setError('Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  if (user) {
    const label = user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'Account';
    return (
      <div className="flex items-center gap-2 shrink-0">
        <span className="hidden lg:inline text-xs font-medium text-slate-600 max-w-[110px] truncate">
          {label}
        </span>
        <button
          onClick={handleSignOut}
          disabled={busy}
          title={`Signed in as ${user.email ?? label} — click to sign out`}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    );
  }

  return (
    <div className="relative shrink-0">
      <button
        onClick={handleSignIn}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
      >
        <LogIn className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{busy ? 'Signing in…' : 'Sign in'}</span>
      </button>
      {error && (
        <div className="absolute right-0 top-full mt-1 w-56 rounded-md bg-white border border-red-200 text-red-700 p-2 text-[11px] z-30 shadow-sm">
          {error}
        </div>
      )}
    </div>
  );
};
