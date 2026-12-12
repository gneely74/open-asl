#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const prebuilt = existsSync('.serve-prebuilt') && existsSync('apps/web/dist/index.html');
const cmd = prebuilt ? 'serve' : 'dev:local';
const res = spawnSync('pnpm', ['run', cmd], { stdio: 'inherit' });
process.exit(res.status ?? 1);
