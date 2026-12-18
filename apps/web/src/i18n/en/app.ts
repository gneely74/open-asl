import type { Catalog } from '..';

/** The English text of the app's shell (the files at the top of src, but GameScreen.tsx). */
export const app = {
  /** Splashes shown while a page's code loads. */
  'app.app.readingServiceRecord': 'Reading service record…',
  'app.app.readingReport': 'Reading the after action report…',
  'app.app.openingCharts': 'Opening the charts…',
  /** The scenario explorer, a map of scenarios on a globe. */
  'app.app.unfoldingAtlas': 'Unfolding the atlas…',

  /** Shown in "Something went wrong in {what}." (ui.errorBoundary.failed) when the whole app fails to render. */
  'app.main.errorWhat': 'the app',

  /** The Lobby footer's badge for the game server. */
  'app.backendStatus.connectingEmulators': 'Connecting to local emulators…',
  'app.backendStatus.connecting': 'Connecting…',
  /** `error` is the reason the call failed. */
  'app.backendStatus.emulatorsDown':
    'Local emulators unavailable: {error} — start it with pnpm dev',
  'app.backendStatus.serverDown': 'Server unavailable: {error}',
  /** `hash` is the start of the rules' version hash. */
  'app.backendStatus.emulatorsUp': 'Local emulators · ruleset {hash}',
  'app.backendStatus.serverUp': 'Server online · ruleset {hash}',
} as const satisfies Catalog;
