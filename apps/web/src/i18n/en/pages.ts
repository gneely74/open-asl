import type { Catalog } from '..';

/** The English text of the pages (src/pages). */
export const pages = {
  /** The page for a signed-in account that is not admitted to the closed beta. */
  'pages.notInvited.errorTitle': 'Something jammed',
  /** `command` is the command, shown as code. */
  'pages.notInvited.backendHint': 'If the local backend is not running, start it with {command}.',
  'pages.notInvited.title': 'Not on the list',
  /** `email` is the account's address, in bold. */
  'pages.notInvited.notInvitedEmail':
    '{email} has not been invited yet. The game is in a closed beta; invitations go out in waves.',
  'pages.notInvited.notInvitedAccount':
    'This account has not been invited yet. The game is in a closed beta; invitations go out in waves.',
  /** `link` is a link whose text is pages.notInvited.signUp. */
  'pages.notInvited.wrongAccount':
    'Signed in with the wrong account? Sign out and try the address your invitation went to. Want in? {link}.',
  'pages.notInvited.signUp': 'Sign up for the beta',
  'pages.notInvited.signOut': 'Sign out',
  'pages.notInvited.frontPage': 'Front page',

  /** The front page. */
  'pages.landing.enterLobby': 'Enter the lobby',
  'pages.landing.signIn': 'Sign in',
  'pages.landing.tagline': 'Advanced Squad Leader in the browser.',
  /** In bold, before pages.landing.ledeRest. */
  'pages.landing.ledeStrong': 'Every rule enforced by the engine.',
  'pages.landing.ledeRest': 'Play hotseat or live online.',
  'pages.landing.signInToPlay': 'Sign in to play',
  'pages.landing.why': 'Why Open ASL',
  'pages.landing.engineTitle': 'The engine is the referee',
  'pages.landing.engineBody':
    'Every phase, every die roll and every rule is resolved by the rules engine. Nothing to look up, nothing to argue.',
  'pages.landing.starterKitTitle': 'Starter Kit rules, complete',
  'pages.landing.starterKitBody':
    'Infantry, support weapons, Guns and ordnance, vehicles and armoured combat, and the Pacific, played to the ASL Starter Kit rules.',
  'pages.landing.fullAslTitle': 'Full ASL under way',
  'pages.landing.fullAslBody':
    'Multi-level Locations, buildings and hills, and the rest of Chapter A, built rule by rule on the same engine.',
  'pages.landing.onlineTitle': 'Hotseat and online',
  'pages.landing.onlineBody':
    'Play both sides at one screen, or live online with clocks, open seats, challenges, chat and spectating.',
  'pages.landing.aarTitle': 'After Action Reports',
  'pages.landing.aarBody':
    'Every finished game gets a report: the story of the battle, the casualties, the turning points and a replay.',
  'pages.landing.atlasTitle': 'Scenario atlas',
  'pages.landing.atlasBody': 'Every scenario on a globe, searchable by nation, year and product.',
  /** The legal notice at the foot of the front page. */
  'pages.landing.notice':
    'A free, non-commercial project. Open ASL is not affiliated with or endorsed by Multi-Man Publishing or Hasbro. Advanced Squad Leader is a trademark of Hasbro, Inc. used under licence by Multi-Man Publishing.',

  /** Sign-in errors, by the sign-in service's error code. */
  'pages.login.googleBlocked':
    'Google sign-in could not load. An extension or privacy setting may be blocking it: try a private window with extensions off, or another browser or network.',
  'pages.login.wrongCredentials': 'Wrong email or password.',
  'pages.login.invalidEmail': 'That is not an email address.',
  'pages.login.tooManyRequests': 'Too many attempts. Try again in a few minutes.',
  'pages.login.popupClosed': 'The sign-in window was closed.',
  'pages.login.popupBlocked': 'The browser blocked the sign-in window.',
  'pages.login.networkFailed':
    'Could not reach the sign-in service. Check your connection, or try another browser or network.',

  'pages.login.verifyTitle': 'Verify your email',
  /** `email` is the account's address, in bold. */
  'pages.login.verifySent':
    'A verification link was sent to {email}. Follow it, then come back here.',
  'pages.login.sentAgain': 'Sent again. Check your inbox.',
  'pages.login.resend': 'Resend the link',
  'pages.login.verified': 'I have verified it',
  'pages.login.signOut': 'Sign out',
  'pages.login.title': 'Report for duty',
  'pages.login.inviteOnly':
    'The game is invite-only for now. Sign in with the address your invitation went to.',
  'pages.login.google': 'Continue with Google',
  /** Between the Google button and the email form. */
  'pages.login.or': 'or',
  'pages.login.email': 'Email',
  'pages.login.password': 'Password',
  'pages.login.signingIn': 'Signing in…',
  'pages.login.signIn': 'Sign in',
  'pages.login.resetSent':
    'If that address has an account, a reset link is on its way. It can take a few minutes: check your Spam or Junk folder too.',
  'pages.login.forgot': 'Forgot your password?',
  /** `link` is a link whose text is pages.login.signUp. */
  'pages.login.noInvitation': 'No invitation yet? {link}.',
  'pages.login.signUp': 'Sign up for the beta',
} as const satisfies Catalog;
