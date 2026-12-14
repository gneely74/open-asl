// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';

const signOut = vi.fn(async () => {});
vi.mock('../src/auth/AuthProvider', () => ({ signOut: () => signOut(), useAuth: () => ({ status: 'member', user: { uid: 'u1' } }) }));
vi.mock('../src/firebase', () => ({ realtime: {} }));
vi.mock('firebase/database', () => ({
  ref: () => ({}),
  get: async () => ({ val: () => null }),
  onValue: () => () => {},
  onDisconnect: () => ({ remove: async () => {}, cancel: async () => {} }),
  remove: async () => {},
  set: async () => {},
  serverTimestamp: () => 0,
}));
vi.mock('../src/ui/Modal', () => ({ Modal: ({ children }: { children: unknown }) => createElement('div', { className: 'modal' }, children as never) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Tabs of one browser: a message reaches every other channel of the same name, at once. */
class FakeChannel {
  static open: FakeChannel[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    FakeChannel.open.push(this);
  }
  postMessage(data: unknown) {
    for (const c of FakeChannel.open) if (c !== this && c.name === this.name) c.onmessage?.({ data });
  }
  close() {
    FakeChannel.open = FakeChannel.open.filter((c) => c !== this);
  }
}

const { LobbyIdleGuard } = await import('../src/lobby-v2/LobbyIdleGuard');
const { MemberPresence } = await import('../src/lobby-v2/Presence');
const { ACTIVITY_CHANNEL, ACTIVITY_SHOUT_MS } = await import('../src/lobby-v2/presenceRules');

let root: Root | null = null;
let host: HTMLDivElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  signOut.mockClear();
  FakeChannel.open = [];
  vi.stubGlobal('BroadcastChannel', FakeChannel);
});
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const mount = () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(LobbyIdleGuard)));
};
/** Another tab of the app, open on `path`, with its presence running. */
const otherTab = (path: string) => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const r = createRoot(el);
  act(() => r.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(MemberPresence))));
  return () => {
    act(() => r.unmount());
    el.remove();
  };
};
const minutes = (n: number) => act(() => void vi.advanceTimersByTime(n * 60_000));

/**
 * An idle Lobby tab signs its member out after 30 minutes, to release their seat. Signing out ends the session in every
 * tab of the browser, so a Lobby tab left open beside a match must never do it while the match tab is open.
 */
describe('Lobby idle timeout', () => {
  it('signs out a Lobby tab idle for 30 minutes with nothing else open', () => {
    mount();
    minutes(29);
    expect(signOut).not.toHaveBeenCalled();
    expect(host!.textContent).toMatch(/Still in the Lobby|inactive for 28 minutes/);
    minutes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('never signs out while another tab is open on a match, input or none', () => {
    mount();
    const matchTab = new FakeChannel(ACTIVITY_CHANNEL);
    for (let t = 0; t < 120; t += ACTIVITY_SHOUT_MS / 60_000) {
      matchTab.postMessage('active');
      minutes(ACTIVITY_SHOUT_MS / 60_000);
    }
    expect(signOut).not.toHaveBeenCalled();
    // The match tab closed: the Lobby tab times out 30 minutes later.
    matchTab.close();
    minutes(30);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('a tab open on a match keeps it from signing out for hours without input; closed, the Lobby tab times out', () => {
    mount();
    const close = otherTab('/app/starter-kit/match/m1');
    minutes(180);
    expect(signOut).not.toHaveBeenCalled();
    close();
    minutes(30);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('another idle Lobby tab does not keep it in', () => {
    mount();
    const close = otherTab('/app/starter-kit/home');
    minutes(30);
    expect(signOut).toHaveBeenCalled();
    close();
  });
});
