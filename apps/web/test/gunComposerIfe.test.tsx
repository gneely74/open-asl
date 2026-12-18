import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GunComposer } from '../src/panels/GunComposer';

/*
 * The Gun's composer for an IFE shot (ASLRB C2.29; SK4 6.8): no To Hit number, but the attack on the IFT, as the fire
 * preview shows it: FP → column, DRM and the notes behind it (a Covered Arc change among them).
 */
const base = { gunLabel: 'German 20L AA Gun', mannedBy: 'German 8-0', ammo: null, intensive: false, target: 'P6', onCancel() {} };
const thNone = { illegal: null, th: null, red: false, ch: null, drm: 0, parts: [], hitOn: null, caChange: 0, nonStopped: false };

describe('the IFE shot in the Gun composer', () => {
  it('shows FP, column and DRM with the Covered Arc change; no To Hit line', () => {
    const html = renderToStaticMarkup(<GunComposer {...base} targetType="IFE" preview={thNone} ife={{ illegal: null, fp: 4, column: 4, drm: 1, drmRange: { lo: 1, hi: 1 }, parts: ['+1 Covered Arc change'] }} />);
    expect(html).toMatch(/4 FP → <b>4<\/b> col · DRM \+1/);
    expect(html).toMatch(/\+1 Covered Arc change · LOS and hindrances are checked when you fire/);
    expect(html).not.toMatch(/TH <b>/);
    expect(html).toMatch(/turns the Gun first, at a DRM on the IFT/);
  });

  it('a refused IFE shot shows the engine\'s reason', () => {
    const html = renderToStaticMarkup(<GunComposer {...base} targetType="IFE" preview={thNone} ife={{ illegal: 'Out of range', fp: 4, column: 4, drm: 0, drmRange: { lo: 0, hi: 0 }, parts: [] }} />);
    expect(html).toMatch(/class="error">Out of range</);
  });
});
