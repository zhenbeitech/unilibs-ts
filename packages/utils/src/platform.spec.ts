import { expect, it } from 'vitest';
import * as utils from './index.js';
import manifest from '../package.json';

it('loads without browser globals, third-party dependencies or peers', () => {
  expect('window' in globalThis).toBe(false);
  expect(manifest).not.toHaveProperty('dependencies');
  expect(manifest).not.toHaveProperty('peerDependencies');
  expect(utils).not.toHaveProperty('getSafeStorage');
  expect(utils).not.toHaveProperty('useStore');
  expect(utils.buildRequestHeaders({}, 'test')).toMatchObject({ Authorization: 'Bearer test' });
  expect(new utils.ApiError(401, { message: 'test' })).toMatchObject({ status: 401, message: 'test' });
  expect(utils.toQueryString({ page: 2 })).toBe('page=2');
  expect(utils.createMemoryStorageAdapter({ theme: 'light' }).getItem('theme')).toBe('light');
});

it('can log through an injected sink without a global Console type', () => {
  const entries: unknown[][] = [];
  const record = (...args: unknown[]) => {
    entries.push(args);
  };
  const logger = utils.createLogger({ sink: { log: record, info: record, warn: record, error: record } });
  logger.info('ready', { ok: true });
  expect(entries).toEqual([['ready', { ok: true }]]);
});
