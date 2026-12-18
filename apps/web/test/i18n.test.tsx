import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { t, tx, type Message } from '../src/i18n';
import { areas, en } from '../src/i18n/en';

const forms = (m: Message): string[] => (typeof m === 'string' ? [m] : Object.values(m));

describe('the English catalog', () => {
  it("gives every key once, under its area's name", () => {
    for (const [area, catalog] of Object.entries(areas)) {
      for (const key of Object.keys(catalog)) expect(key.startsWith(`${area}.`), key).toBe(true);
    }
    // Spreading the areas into one catalog would let a key given twice hide the first.
    const total = Object.values(areas).reduce((n, catalog) => n + Object.keys(catalog).length, 0);
    expect(Object.keys(en)).toHaveLength(total);
  });

  it('writes its placeholders {name}, with no other brace', () => {
    for (const [key, message] of Object.entries(en)) {
      for (const text of forms(message))
        expect(text.replace(/\{\w+\}/g, ''), key).not.toMatch(/[{}]/);
    }
  });
});

describe('t', () => {
  it("gives a message's text", () => {
    expect(t('settings.title')).toBe('Settings');
  });

  it('fills the placeholders', () => {
    expect(t('settings.sound.volume', { label: 'Master' })).toBe('Master volume');
  });

  it('picks the plural form for count, by the language’s plural rules', () => {
    const upTo = (count: number) =>
      t('screen.fortifyPanel.upTo', { count, chosen: `0 of ${count}` });
    expect(upTo(1)).toBe('Up to 1 Location: 0 of 1 chosen.');
    expect(upTo(2)).toBe('Up to 2 Locations: 0 of 2 chosen.');
    expect(upTo(0)).toBe('Up to 0 Locations: 0 of 0 chosen.');
  });

  it('leaves a placeholder with no value as written', () => {
    expect(t('settings.sound.volume', {} as { label: string })).toBe('{label} volume');
  });
});

describe('tx', () => {
  it('puts elements where the placeholders are', () => {
    expect(
      renderToStaticMarkup(<p>{tx('settings.sound.volume', { label: <b>Master</b> })}</p>),
    ).toBe('<p><b>Master</b> volume</p>');
  });

  it('gives the plain text of a message with no placeholders', () => {
    expect(renderToStaticMarkup(<p>{tx('settings.title')}</p>)).toBe('<p>Settings</p>');
  });
});
