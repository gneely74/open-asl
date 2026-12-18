import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Emblem } from '../ui/Emblem';
import { useRulesets } from './ruleset';
import { t } from '../i18n';

export function RulesetGate() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rulesets = useRulesets();
  const remembered = rulesets.find((r) => r.enabled && r.id === sessionStorage.getItem('asl.ruleset'));
  if (remembered && params.get('change') !== '1') return <Navigate to={`/app/${remembered.id}/home`} replace />;
  return (
    <main className="ruleset-gate">
      <div className="ruleset-gate__mark"><Emblem /></div>
      <p className="eyebrow">{t('lobby.rulesetGate.eyebrow')}</p>
      <h1>{t('lobby.rulesetGate.title')}</h1>
      <p className="ruleset-gate__intro">{t('lobby.rulesetGate.intro')}</p>
      <div className="ruleset-options">
        {rulesets.map((ruleset) => (
          <button
            key={ruleset.id}
            className={`ruleset-option ${ruleset.enabled ? '' : 'is-disabled'}`}
            disabled={!ruleset.enabled}
            onClick={() => { sessionStorage.setItem('asl.ruleset', ruleset.id); navigate(`/app/${ruleset.id}/home`); }}
          >
            <span className="ruleset-option__status">{!ruleset.enabled ? t('lobby.rulesetGate.comingSoon') : ruleset.id === 'full-asl' ? t('lobby.rulesetGate.inDevelopment') : t('lobby.rulesetGate.available')}</span>
            <b>{ruleset.name}</b>
            <span>{ruleset.description}</span>
          </button>
        ))}
      </div>
    </main>
  );
}
