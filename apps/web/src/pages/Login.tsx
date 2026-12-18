import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { signInWithEmailAndPassword, signInWithPopup } from 'firebase/auth';
import { signOut, useAuth } from '../auth/AuthProvider';
import { api, auth, errorOf, googleProvider } from '../firebase';
import { Emblem } from '../ui/Emblem';
import { t, tx, type MessageKey } from '../i18n';

const GOOGLE_BLOCKED = 'pages.login.googleBlocked';

const MESSAGES = {
  'invalid-credential': 'pages.login.wrongCredentials',
  'user-not-found': 'pages.login.wrongCredentials',
  'wrong-password': 'pages.login.wrongCredentials',
  'invalid-email': 'pages.login.invalidEmail',
  'too-many-requests': 'pages.login.tooManyRequests',
  'popup-closed-by-user': 'pages.login.popupClosed',
  'popup-blocked': 'pages.login.popupBlocked',
  // Firebase reports these when the Google sign-in window cannot load or hand back to this page: an ad or
  // privacy blocker, strict cookie settings, an in-app browser, or a network that filters Google.
  'internal-error': GOOGLE_BLOCKED,
  'network-request-failed': 'pages.login.networkFailed',
  'web-storage-unsupported': GOOGLE_BLOCKED,
  'operation-not-supported-in-this-environment': GOOGLE_BLOCKED,
} as const satisfies Record<string, MessageKey>;

/** The message for a sign-in error code, if it has one of its own. */
const messageFor = (code: string) =>
  (MESSAGES as Partial<Record<string, (typeof MESSAGES)[keyof typeof MESSAGES]>>)[code];

/** Sign in. There is no sign-up: the game is invite-only, and claimProfile decides who gets through. */
export function Login() {
  const state = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [params] = useSearchParams();
  // Where to go once signed in: a same-origin path (a replay, a report), else the lobby.
  const next = params.get('next') ?? '';
  const after = next.startsWith('/') && !next.startsWith('//') ? next : '/app';

  if (state.status === 'member') return <Navigate to={after} replace />;
  if (state.status === 'not-invited' || state.status === 'error') return <Navigate to="/not-invited" replace />;

  const attempt = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      const { code, message } = errorOf(e);
      const known = messageFor(code);
      setError(known ? t(known) : message);
    } finally {
      setBusy(false);
    }
  };

  const withPassword = (e: FormEvent) => {
    e.preventDefault();
    void attempt(() => signInWithEmailAndPassword(auth, email.trim(), password));
  };

  return (
    <div className="gate">
      <div className="gate-card">
        <Link to="/" className="brand">
          <Emblem size={56} />
          <span>
            OPEN <b>ASL</b>
          </span>
        </Link>

        {state.status === 'unverified' ? (
          <>
            <h1>{t('pages.login.verifyTitle')}</h1>
            <p>
              {tx('pages.login.verifySent', { email: <b>{state.user.email}</b> })}
            </p>
            <div className="buttons">
              <button className="primary" disabled={busy} onClick={() => attempt(async () => { await api('requestEmailVerification', undefined); setNote(t('pages.login.sentAgain')); })}>
                {t('pages.login.resend')}
              </button>
              <button disabled={busy} onClick={() => attempt(() => state.user.reload().then(() => location.reload()))}>
                {t('pages.login.verified')}
              </button>
              <button className="ghost" onClick={() => signOut()}>
                {t('pages.login.signOut')}
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>{t('pages.login.title')}</h1>
            <p className="muted">{t('pages.login.inviteOnly')}</p>
            <button className="google" disabled={busy || state.status === 'loading'} onClick={() => attempt(() => signInWithPopup(auth, googleProvider))}>
              <GoogleMark /> {t('pages.login.google')}
            </button>
            <div className="or">
              <span>{t('pages.login.or')}</span>
            </div>
            <form onSubmit={withPassword} className="gate-form">
              <input type="email" required autoComplete="email" placeholder={t('pages.login.email')} value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t('pages.login.email')} />
              <input type="password" required autoComplete="current-password" placeholder={t('pages.login.password')} value={password} onChange={(e) => setPassword(e.target.value)} aria-label={t('pages.login.password')} />
              <button className="primary" disabled={busy || state.status === 'loading'}>
                {busy ? t('pages.login.signingIn') : t('pages.login.signIn')}
              </button>
            </form>
            <button
              className="link"
              disabled={busy || !email}
              onClick={() => attempt(async () => { await api('requestPasswordReset', { email: email.trim() }); setNote(t('pages.login.resetSent')); })}
            >
              {t('pages.login.forgot')}
            </button>
          </>
        )}
        {error && <p className="warn">{error}</p>}
        {note && <p className="muted small">{note}</p>}
        <p className="muted small">
          {tx('pages.login.noInvitation', { link: <Link to="/#notify">{t('pages.login.signUp')}</Link> })}
        </p>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.4 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z" />
      <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.7 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.3 0 11.7-2.1 15.6-5.7l-7.7-6c-2.1 1.4-4.8 2.3-7.9 2.3-6.3 0-11.6-3.9-13.5-9.4l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
