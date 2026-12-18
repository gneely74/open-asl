import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { Emblem } from '../../ui/Emblem';
import { t, type MessageKey } from '../../i18n';

const FEATURES = [
  { title: 'pages.landing.engineTitle', body: 'pages.landing.engineBody' },
  { title: 'pages.landing.starterKitTitle', body: 'pages.landing.starterKitBody' },
  { title: 'pages.landing.fullAslTitle', body: 'pages.landing.fullAslBody' },
  { title: 'pages.landing.onlineTitle', body: 'pages.landing.onlineBody' },
  { title: 'pages.landing.aarTitle', body: 'pages.landing.aarBody' },
  { title: 'pages.landing.atlasTitle', body: 'pages.landing.atlasBody' },
] as const satisfies readonly { title: MessageKey; body: MessageKey }[];

/** The front page of a self-hosted Open ASL: what it is, and the way in. */
export function Landing() {
  const auth = useAuth();
  return (
    <div className="landing">
      <header className="landing-bar">
        <Link to="/" className="brand">
          <Emblem size={36} />
          <span>
            OPEN <b>ASL</b>
          </span>
        </Link>
        <nav>
          {auth.status === 'member' ? (
            <Link to="/app" className="btn primary">
              {t('pages.landing.enterLobby')}
            </Link>
          ) : (
            <Link to="/login" className="btn">
              {t('pages.landing.signIn')}
            </Link>
          )}
        </nav>
      </header>

      <section className="hero">
        <Emblem size={140} />
        <h1>
          OPEN <span>ASL</span>
        </h1>
        <p className="tagline">{t('pages.landing.tagline')}</p>
        <p className="lede">
          <strong>{t('pages.landing.ledeStrong')}</strong> {t('pages.landing.ledeRest')}
        </p>
        <div className="hero-cta">
          <Link to={auth.status === 'member' ? '/app' : '/login'} className="btn primary">
            {auth.status === 'member' ? t('pages.landing.enterLobby') : t('pages.landing.signInToPlay')}
          </Link>
        </div>
      </section>

      <section className="landing-section wide">
        <h2>{t('pages.landing.why')}</h2>
        <div className="why-grid">
          {FEATURES.map((card) => (
            <article key={card.title} className="why-card">
              <h3>{t(card.title)}</h3>
              <p>{t(card.body)}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="landing-foot">
        <p className="muted small">
          {t('pages.landing.notice')}
        </p>
      </footer>
    </div>
  );
}
