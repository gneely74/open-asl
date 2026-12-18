import type { Catalog } from '..';

/** The English text of the settings (src/settings). */
export const settings = {
  'settings.title': 'Settings',
  'settings.close': 'Close settings',
  'settings.categories': 'Settings categories',
  'settings.tab.general': 'General',
  'settings.tab.visuals': 'Visuals',

  'settings.sound.title': 'Sound',
  'settings.sound.mute': 'Mute everything',
  'settings.sound.master': 'Master',
  'settings.sound.effects': 'Effects',
  /** A volume slider's accessible name: `label` is the slider's (Master, Effects). */
  'settings.sound.volume': '{label} volume',
  'settings.sound.try': 'Try:',
  'settings.sound.rifles': 'Rifles',
  'settings.sound.lightMg': 'Light MG',
  'settings.sound.heavyMg': 'Heavy MG',
  'settings.sound.explosion': 'Explosion',
  'settings.sound.dice': 'Dice',
  'settings.sound.phaseWheel': 'Phase wheel',
  'settings.sound.recorded':
    'Recorded sounds: {effects} effects, {loaded}/{total} files loaded. The rest are synthesized.',
  'settings.sound.recordedWithManifest':
    'Recorded sounds: {effects} effects, {loaded}/{total} files loaded, with your audio/manifest.json. The rest are synthesized.',

  'settings.prompts.title': 'Prompts',
  'settings.prompts.callStrip': '"Your call" strip',
  'settings.prompts.callStripHelp':
    'The strip over the board when the game waits on you mid-phase (Defensive First Fire, a ROF choice). Off, the board edge still glows and Pass waits in the top bar, on the action wheel and in the orders panel.',
  'settings.prompts.followAction': 'Follow the action',
  'settings.prompts.followActionHelp':
    "The map pans, gently, to your opponent's moves and shots when they happen out of view. Panning or zooming the map yourself pauses it for a few seconds.",

  'settings.motion.title': 'Motion',
  'settings.motion.cinematics': 'Cinematics',
  'settings.motion.full': 'full',
  'settings.motion.fast': 'fast',
  'settings.motion.off': 'off',
  'settings.motion.cinematicsHelp':
    'Full plays the phase wheel, dice and combat results at a readable pace; Fast shortens them; Off skips them.',
  'settings.motion.weather': 'Weather on the map',
  'settings.motion.weatherHelp':
    'Falling snow, rain and fog drawn over the map when the scenario has them. Off with cinematics off.',

  'settings.board.title': 'Board',
  'settings.board.hexSize': 'Hex size',
  'settings.board.hexSizeHelp':
    'Larger hexes leave more room around the counters in a crowded hex. The counters keep their size on screen; the map is zoomed in to match.',
  'settings.board.turretArtwork': 'Rotating turret artwork',
  'settings.board.turretArtworkHelp':
    'Show the turret and barrel turning on the counter. Turn off to use the classic turret facing display.',
  'settings.board.stackCard': 'Stack card on hover',
  'settings.board.stackCardHelp':
    'The card that opens beside the pointer when it rests on a hex. Esc or its ✕ closes it until you move to another hex. Off, the orders panel still lists the stack under the pointer.',
  'settings.board.stackCardHold': 'Stack card stays while pointed at',
  'settings.board.stackCardHoldHelp':
    'On, moving onto the card keeps it open so you can tick units and right-click them on it. Off, the card is only a readout: it closes as soon as the pointer leaves the hex, even across the card, and you tick units in the orders panel.',
} as const satisfies Catalog;
