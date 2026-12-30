import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const manifests = Object.fromEntries(readdirSync('packages').map((dir) => [dir, JSON.parse(readFileSync('packages/' + dir + '/package.json', 'utf8'))]));
test('single release with 12 separately installable packages', () => {
  assert.deepEqual(Object.keys(manifests).sort(), [
    'base',
    'design-tokens',
    'dvml-core',
    'dvml-schema',
    'form-schema',
    'http',
    'http-ky',
    'iam',
    'rest',
    'rest-client',
    'rest-nest',
    'testing',
  ]);
  assert.equal(new Set(Object.values(manifests).map((m) => m.version)).size, 1);
});
test('framework-free packages never require a framework or a UI kit', () => {
  for (const name of ['base', 'rest', 'rest-client', 'http', 'http-ky', 'testing']) {
    const pkg = manifests[name];
    for (const key of Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies })) {
      assert.ok(['ky', ...['base', 'http', 'rest'].map((n) => '@zhenbei/unilibs-' + n)].includes(key), name + ' imports ' + key);
    }
  }
});
test('the identity SDK and Nest are opt-in', () => {
  for (const name of ['@uiam/uiam-sdk-js', '@nestjs/common']) {
    assert.equal(manifests.iam.peerDependenciesMeta[name]?.optional, true, name);
  }
});

test('local identity declarations do not require the optional SDK', () => {
  const dir = 'packages/iam/dist';
  for (const f of readdirSync(dir, { recursive: true }).filter((name) => name.endsWith('.d.ts'))) {
    assert.doesNotMatch(readFileSync(dir + '/' + f, 'utf8'), /@uiam\/uiam-sdk-js/, f);
  }
});
test('server pages, cursor and Problem responses are accepted by clients and fixtures', async () => {
  const { Pages, CursorPages } = await import('../packages/rest/dist/index.js');
  const { isPageResult, isCursorPage, parseProblem, hasNextPage } = await import('../packages/rest-client/dist/index.js');
  const { GlobalExceptionFilter, BusinessException } = await import('../packages/rest-nest/dist/index.js');
  const { assertPageResultEnvelope, assertStandardErrorBody } = await import('../packages/testing/dist/index.js');
  for (const result of [Pages.empty(), Pages.all([]), Pages.of([2], 21, 2, 20)]) {
    assertPageResultEnvelope(result);
    assert.ok(isPageResult(result));
    assert.equal(hasNextPage(result.pagination), false);
  }
  assert.ok(isCursorPage(CursorPages.of([1], false)));
  let body, status;
  const headers = {};
  const response = {
    setHeader(k, v) {
      headers[k] = v;
    },
    status(s) {
      status = s;
      return this;
    },
    json(b) {
      body = b;
    },
  };
  const req = { headers: {}, id: 'trace1', method: 'GET', url: '/items?param=value' };
  new GlobalExceptionFilter().catch(new BusinessException('Conflict', 409), { switchToHttp: () => ({ getRequest: () => req, getResponse: () => response }) });
  assertStandardErrorBody(body);
  assert.equal(headers['Content-Type'], 'application/problem+json');
  assert.equal(status, 409);
  assert.equal(parseProblem(body)?.status, status);
  assert.equal(parseProblem(body)?.code, 'conflict');
  assert.equal(body.instance, '/items#trace1');
});
