import { deleteApp, initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';
import { afterEach, describe, expect, it } from 'vitest';
import { connectSameOriginDatabaseEmulator } from '../src/databaseEmulator';

type RepoInfo = {
  host: string;
  internalHost: string;
  secure: boolean;
  webSocketOnly: boolean;
  isUsingEmulator: boolean;
  namespace: string;
};

const apps: ReturnType<typeof initializeApp>[] = [];

function createTestDatabase(databaseURL: string, name: string) {
  const app = initializeApp({ projectId: 'demo-asl-web', apiKey: 'demo-key', databaseURL }, name);
  apps.push(app);
  const database = getDatabase(app);
  const repoInfo = () => (database as unknown as { _repoInternal: { repoInfo_: RepoInfo } })._repoInternal.repoInfo_;
  return { database, repoInfo };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
});

describe('local Realtime Database connection', () => {
  it('marks the repo as an emulator on a LAN HTTP origin and keeps websocket-only mode', () => {
    const { database, repoInfo } = createTestDatabase('ws://192.168.74.210:5173/?ns=demo-asl-web-default-rtdb', 'rtdb-lan');

    connectSameOriginDatabaseEmulator(database, { hostname: '192.168.74.210', port: '5173', protocol: 'http:' });

    expect(repoInfo()).toMatchObject({
      host: '192.168.74.210:5173',
      internalHost: '192.168.74.210:5173',
      secure: false,
      webSocketOnly: true,
      isUsingEmulator: true,
      namespace: 'demo-asl-web-default-rtdb',
    });
  });

  it('uses the proxied HTTPS origin without downgrading to insecure ws://', () => {
    const { database, repoInfo } = createTestDatabase('wss://asl.example.test/?ns=demo-asl-web-default-rtdb', 'rtdb-https');

    connectSameOriginDatabaseEmulator(database, { hostname: 'asl.example.test', port: '', protocol: 'https:' });

    expect(repoInfo()).toMatchObject({
      host: 'asl.example.test:443',
      internalHost: 'asl.example.test:443',
      secure: true,
      webSocketOnly: true,
      isUsingEmulator: true,
      namespace: 'demo-asl-web-default-rtdb',
    });
  });
});
