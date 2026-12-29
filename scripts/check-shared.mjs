// Native ESM must resolve built modules and JSON without a TS loader or DOM.
import assert from 'node:assert/strict';
import { defineTokens } from '../packages/design-tokens/dist/index.js';
import { FetchHttpAdapter } from '../packages/http/dist/index.js';
import { KyHttpAdapter } from '../packages/http-ky/dist/index.js';
import { buildListQuery } from '../packages/rest-client/dist/index.js';
import { portalHomeExample, validatePageJson } from '../packages/dvml-schema/dist/index.js';
import { deepClone } from '../packages/dvml-core/dist/index.js';
import { validateFormDsl } from '../packages/form-schema/dist/index.js';

assert.ok(defineTokens());
assert.ok(new FetchHttpAdapter({ baseUrl: 'https://example.org' }));
assert.ok(new KyHttpAdapter({ baseUrl: 'https://example.org' }));
assert.deepEqual(buildListQuery({ page: 2, size: 5 }), { page: '2', size: '5' });
const result = validatePageJson(deepClone(portalHomeExample));
assert.ok(result.ok && !result.degraded);
assert.equal(validateFormDsl({}).ok, false);
