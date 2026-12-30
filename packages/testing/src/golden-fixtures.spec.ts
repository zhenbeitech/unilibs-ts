import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// protocol 域自 rest 根入口取得（0.3.0 单一导出）
import { Pages } from '@zhenbei/unilibs-rest';
// testing
import { assertPageResultEnvelope } from './assert-page-result.ts';
import { assertStandardErrorBody } from './assert-error-body.ts';

const fixturesDir = fileURLToPath(new URL('../fixtures', import.meta.url));

describe('golden fixtures：跨语言契约锚点', () => {
  it('page-result.golden.json 与 Pages.of 产出逐字节一致', () => {
    const golden = JSON.parse(readFileSync(`${fixturesDir}/page-result.golden.json`, 'utf-8')) as {
      sample: unknown;
    };
    const produced = Pages.of(
      [
        { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', name: '样例行一', created_at: '2026-10-05T10:00:00' },
        { uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7', name: '样例行二', created_at: '2026-10-05T11:30:00' },
      ],
      137,
      2,
      20,
    );
    expect(produced).toEqual(golden.sample);
    assertPageResultEnvelope(produced, 'golden sample');
  });

  it('error-body.golden.json 两个样例均满足 §八.2 形状', () => {
    const golden = JSON.parse(readFileSync(`${fixturesDir}/error-body.golden.json`, 'utf-8')) as {
      withTrace: unknown;
      withoutTrace: unknown;
    };
    assertStandardErrorBody(golden.withTrace, 'withTrace');
    assertStandardErrorBody(golden.withoutTrace, 'withoutTrace');
    expect(golden.withoutTrace).not.toHaveProperty('trace_id');
  });
});

it('rejects the former numeric error and the former current field', () => {
  expect(() => assertStandardErrorBody({ code: 400, msg: 'bad' })).toThrow();
  expect(() => assertPageResultEnvelope({ data: [], pagination: { current: 1, size: 10, total: 0, pages: 0 } })).toThrow();
});
