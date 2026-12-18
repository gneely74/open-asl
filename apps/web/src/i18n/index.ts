import { createElement, Fragment, type ReactNode } from 'react';
import { en } from './en';

/*
 * The interface's text, by key. Code never writes player-facing English itself: it asks `t('panels.rof.fireAgain')`,
 * and the English lives in the catalogs under `./en`, one file per area of the app (`panels.ts` for `src/panels`, …).
 * English is the source language and the fallback: a key that another language has not translated yet shows its
 * English, so a new feature never waits on a translator.
 *
 * A message names its values in braces, `'Fire at {hex}'`, and the call fills them: `t('…', { hex: 'K5' })`. The types
 * follow the English: a placeholder the call does not fill, or a key that does not exist, fails `pnpm typecheck`.
 * A message that depends on a number gives its plural forms, `{ one: '{count} hex', other: '{count} hexes' }`, and the
 * call passes `count`; the language's own plural rules (`Intl.PluralRules`) pick the form.
 *
 * `tx` is `t` for text that holds elements: `tx('…', { name: <b>{label}</b> })` gives a React node, so that a sentence
 * stays one message with its bold word inside, which a translator can move.
 *
 * Tables built when a module loads hold keys, not text: the text is looked up when it is shown.
 */

/** A message's plural forms, by `Intl.PluralRules` category. `other` is required: it is the form of last resort. */
export interface PluralMessage {
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

export type Message = string | PluralMessage;

/** One area's messages: its keys all start with the area's name and a dot. */
export type Catalog = Readonly<Record<string, Message>>;

export type MessageKey = keyof typeof en;

/** The names in braces in a message: `'{n} FP at {hex}'` gives `'n' | 'hex'`. */
type Placeholders<S> = S extends `${string}{${infer P}}${infer Rest}`
  ? P | Placeholders<Rest>
  : never;

/** Every form of a message: the string itself, or each of its plural forms. */
type Forms<M> = M extends string ? M : M[keyof M & keyof PluralMessage];

/** The values a key's message needs: its placeholders, and `count` for plural forms. */
type ParamNames<K extends MessageKey> = (typeof en)[K] extends string
  ? Placeholders<(typeof en)[K]>
  : Placeholders<Forms<(typeof en)[K]>> | 'count';

/** No second argument for a message without placeholders; otherwise an object with each of them. */
type Args<K extends MessageKey, V> = [ParamNames<K>] extends [never]
  ? []
  : [params: { [P in ParamNames<K>]: P extends 'count' ? number : V }];

const locale = 'en';
const catalog: Catalog = en;
const pluralRules = new Intl.PluralRules(locale);

/** The message's text: for one with plural forms, the form `count` takes. */
function pick(key: string, params: Readonly<Record<string, unknown>> | undefined): string {
  const message = catalog[key] ?? (en as Catalog)[key] ?? key;
  if (typeof message === 'string') return message;
  const count = params?.['count'];
  const form = typeof count === 'number' ? pluralRules.select(count) : 'other';
  return message[form] ?? message.other;
}

/** A placeholder with no value stays as written, braces and all, so a missing value shows rather than vanishes. */
const PLACEHOLDER = /\{(\w+)\}/g;

/** The text of a message, its placeholders filled. */
export function t<K extends MessageKey>(key: K, ...[params]: Args<K, string | number>): string {
  const text = pick(key, params);
  if (!params) return text;
  const values: Readonly<Record<string, string | number>> = params;
  return text.replace(PLACEHOLDER, (all, name: string) =>
    name in values ? String(values[name]) : all,
  );
}

/** A message whose placeholders may be elements (a bold name, a key cap): a React node. */
export function tx<K extends MessageKey>(key: K, ...[params]: Args<K, ReactNode>): ReactNode {
  const text = pick(key, params);
  if (!params) return text;
  const values: Readonly<Record<string, ReactNode>> = params;
  // `split` with a capturing group alternates text and placeholder names: odd indexes are names.
  const parts = text
    .split(PLACEHOLDER)
    .map((part, i) => (i % 2 === 0 ? part : part in values ? values[part] : `{${part}}`));
  return createElement(Fragment, null, ...parts);
}
