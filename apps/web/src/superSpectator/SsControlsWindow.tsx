import { useEffect } from 'react';
import { useParams } from 'react-router';
import { useControlsBridge } from './bridge';
import { SsControls } from './SsControls';
import { t } from '../i18n';

/** /app/match/:id/ss/controls — a commentator's controls in a window of their own, linked to the board window. */
export function SsControlsWindow() {
  const { id = '' } = useParams<{ id: string }>();
  const { state, send } = useControlsBridge(id);
  useEffect(() => {
    document.title = t('superSpectator.ssControlsWindow.documentTitle');
  }, []);
  if (!state)
    return (
      <div className="ss-window">
        <div className="ss-waiting">
          <h1>{t('superSpectator.ssControlsWindow.title')}</h1>
          <p>{t('superSpectator.ssControlsWindow.waiting')}</p>
        </div>
      </div>
    );
  return (
    <div className="ss-window">
      <SsControls state={state} send={send} docked={false} />
    </div>
  );
}
