import { Link, Navigate } from 'react-router';
import { signOut, useAuth } from '../auth/AuthProvider';
import { Emblem } from '../ui/Emblem';
import { t, tx } from '../i18n';

/** Signed in, but not on the list (or something went wrong admitting them). */
export function NotInvited() {
  const state = useAuth();
  if (state.status === 'member') return <Navigate to="/app" replace />;
  if (state.status === 'signed-out') return <Navigate to="/login" replace />;
  const email = 'user' in state ? state.user.email : null;
  return (
    <div className="gate">
      <div className="gate-card">
        <Link to="/" className="brand">
          <Emblem size={56} />
          <span>
            OPEN <b>ASL</b>
          </span>
        </Link>
        {state.status === 'error' ? (
          <>
            <h1>{t('pages.notInvited.errorTitle')}</h1>
            <p className="warn">{state.message}</p>
            <p className="muted small">{tx('pages.notInvited.backendHint', { command: <code>pnpm dev</code> })}</p>
          </>
        ) : (
          <>
            <h1>{t('pages.notInvited.title')}</h1>
            <p>
              {email ? tx('pages.notInvited.notInvitedEmail', { email: <b>{email}</b> }) : t('pages.notInvited.notInvitedAccount')}
            </p>
            <p className="muted small">
              {tx('pages.notInvited.wrongAccount', { link: <Link to="/#notify">{t('pages.notInvited.signUp')}</Link> })}
            </p>
          </>
        )}
        <div className="buttons">
          <button onClick={() => signOut()}>{t('pages.notInvited.signOut')}</button>
          <Link to="/" className="btn ghost">
            {t('pages.notInvited.frontPage')}
          </Link>
        </div>
      </div>
    </div>
  );
}
