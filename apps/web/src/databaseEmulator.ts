import { connectDatabaseEmulator, type Database } from 'firebase/database';

type BrowserEndpoint = Pick<Location, 'hostname' | 'port' | 'protocol'>;

type InternalDatabase = Database & {
  _repoInternal?: {
    repoInfo_?: {
      secure?: boolean;
    };
  };
};

/**
 * Route the Realtime Database emulator through the browser's same-origin development proxy.
 *
 * Without `connectDatabaseEmulator`, the SDK leaves `isUsingEmulator` false and overwrites its
 * `internalHost` with the `127.0.0.1:9000` host the emulator returns in its handshake, so any
 * client not on the emulator machine (e.g. a LAN IP or reverse proxy) loses presence on reconnect.
 */
export function connectSameOriginDatabaseEmulator(database: Database, page: BrowserEndpoint) {
  const port = Number(page.port || (page.protocol === 'https:' ? 443 : 80));
  connectDatabaseEmulator(database, page.hostname, port);

  // connectDatabaseEmulator clears `secure` for ordinary hosts. The same-origin proxy speaks the
  // page's protocol and forwards /.ws to the emulator, so HTTPS development must retain WSS.
  const repoInfo = (database as InternalDatabase)._repoInternal?.repoInfo_;
  if (repoInfo) repoInfo.secure = page.protocol === 'https:';
}
