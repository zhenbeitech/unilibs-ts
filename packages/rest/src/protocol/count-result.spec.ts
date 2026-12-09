import { describe, expect, it } from 'vitest';
import { CountResult } from './count-result.ts';

describe('CountResult（REST_API_STANDARD §六.3）', () => {
  it('wire 形状为 {"count":N}', () => {
    expect(JSON.stringify(new CountResult(137))).toBe('{"count":137}');
    expect(new CountResult(0).count).toBe(0);
  });
});
