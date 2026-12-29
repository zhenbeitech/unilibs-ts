import { describe, expect, it } from 'vitest';

import { KyHttpAdapter } from '../ky-adapter.js';

/** 构造注入固定 transform 的 adapter（不发起真实请求，仅测 processResponse） */
function createAdapter() {
  return new KyHttpAdapter({
    baseUrl: '',
    transformRequest: (d) => d,
    // 恒等函数不满足 <T>(data: unknown) => T 的泛型形状，以断言收口
    transformResponse: ((d: unknown) => d) as <T>(data: unknown) => T,
  });
}

describe('KyHttpAdapter.processResponse 空 body 容错', () => {
  it('200 + Content-Length: 0 返回 undefined 而非抛 SyntaxError（void PUT/DELETE）', async () => {
    const adapter = createAdapter();
    const response = new Response(null, { status: 200 });
    const result = await (
      adapter as unknown as {
        processResponse: <T>(response: Response, config: { method: string }) => Promise<T>;
      }
    ).processResponse(response, { method: 'PUT' });
    expect(result).toBeUndefined();
  });

  it('200 + 空白字符 body 同样按 undefined 处理', async () => {
    const adapter = createAdapter();
    const response = new Response('   \n', { status: 200, headers: { 'Content-Type': 'application/json' } });
    const result = await (
      adapter as unknown as {
        processResponse: <T>(response: Response, config: { method: string }) => Promise<T>;
      }
    ).processResponse(response, { method: 'DELETE' });
    expect(result).toBeUndefined();
  });

  it('200 + JSON body 正常解析并走 transformResponse', async () => {
    const adapter = createAdapter();
    const response = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const result = await (
      adapter as unknown as {
        processResponse: <T>(response: Response, config: { method: string }) => Promise<T>;
      }
    ).processResponse(response, { method: 'POST' });
    expect(result).toEqual({ ok: true });
  });

  it('200 + 非法 JSON body 降级为原始文本（与 FetchHttpAdapter 同口径）', async () => {
    const adapter = createAdapter();
    const response = new Response('not-json', { status: 200 });
    const result = await (
      adapter as unknown as {
        processResponse: <T>(response: Response, config: { method: string }) => Promise<T>;
      }
    ).processResponse(response, { method: 'GET' });
    expect(result).toBe('not-json');
  });
});
