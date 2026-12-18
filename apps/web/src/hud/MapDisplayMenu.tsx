import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';

interface Props {
  unitsHidden: boolean;
  onToggleUnits(): void;
  markersHidden: boolean;
  onToggleMarkers(): void;
  objectivesHidden: boolean;
  onToggleObjectives(): void;
  controlMarkersHidden: boolean;
  onToggleControlMarkers(): void;
}

/** One fixed-label toolbar button; the choices stay open so several layers can be changed together. */
export function MapDisplayMenu(props: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const choices = [
    { label: t('hud.mapDisplayMenu.units'), hidden: props.unitsHidden, toggle: props.onToggleUnits },
    { label: t('hud.mapDisplayMenu.statusMarkers'), hidden: props.markersHidden, toggle: props.onToggleMarkers },
    { label: t('hud.mapDisplayMenu.objectives'), hidden: props.objectivesHidden, toggle: props.onToggleObjectives },
    { label: t('hud.mapDisplayMenu.controlMarkers'), hidden: props.controlMarkersHidden, toggle: props.onToggleControlMarkers },
  ];

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !panel.current) return;
      const r = trigger.current.getBoundingClientRect();
      const p = panel.current.getBoundingClientRect();
      setPosition({
        left: Math.max(8, Math.min(r.left, window.innerWidth - p.width - 8)),
        top: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - p.height - 8)),
      });
    };
    place();
    panel.current?.querySelector('input')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" className={`units-btn map-display-trigger ${open || choices.some((c) => c.hidden) ? 'on' : ''}`}
      title={t('hud.mapDisplayMenu.title')}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((v) => !v)}>
      {t('hud.mapDisplayMenu.markers')}
    </button>
    {open && createPortal(
      <div ref={panel} id={id} className="map-display-menu" role="dialog" aria-label={t('hud.mapDisplayMenu.label')} style={position}
        onBlur={(e) => {
          // Tapping a label can briefly clear focus before its checkbox receives it. Outside
          // pointer presses already dismiss the menu; only a real focus destination closes it here.
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== trigger.current) setOpen(false);
        }}>
        <span className="kicker">{t('hud.mapDisplayMenu.showOnMap')}</span>
        {choices.map((c) => <label key={c.label}>
          <input type="checkbox" checked={!c.hidden} onChange={c.toggle} />
          <span>{c.label}</span>
        </label>)}
        <small>{t('hud.mapDisplayMenu.hint')}</small>
      </div>, document.body,
    )}
  </>;
}
