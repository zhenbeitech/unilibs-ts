import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, BadRequestException, InternalServerErrorException, ServiceUnavailableException } from '@nestjs/common';
import type { Response } from 'undici';
import { fetch } from 'undici';
import { get, objectToQueryString, post } from './undici-fetch-client.ts';

vi.mock('undici', () => ({ fetch: vi.fn() }));

const mockedFetch = vi.mocked(fetch);

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, statusText: 'OK', json: async () => body } as unknown as Response;
}

/**
 * undici-fetch-client —— 出站 wire 纪律（§一.2 三层同批的客户端方向）：
 * 出站 camel→snake、入站 snake→camel、错误映射 Nest 异常（网络 503 / 4xx 400 / 5xx 500）。
 */
describe('undici-fetch-client', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
  });

  it('post 默认把请求体 camel→snake，并带 JSON 头', async () => {
    mockedFetch.mockResolvedValueOnce(okResponse({}));

    await post('https://api.example.com/things', { userName: 'a', items: [{ orderId: 1 }] });

    expect(mockedFetch).toHaveBeenCalledTimes(1);
    const [url, config] = mockedFetch.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.com/things');
    const headers = config!.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Accept).toBe('application/json');
    expect(JSON.parse(config!.body as string)).toEqual({ user_name: 'a', items: [{ order_id: 1 }] });
  });

  it('snakecase = false 时请求体原样发出', async () => {
    mockedFetch.mockResolvedValueOnce(okResponse({}));

    await post('https://api.example.com/things', { keepCase: 1 }, false);

    expect(JSON.parse(mockedFetch.mock.calls[0]![1]!.body as string)).toEqual({ keepCase: 1 });
  });

  it('入站响应 JSON 深度 snake→camel 后返回', async () => {
    mockedFetch.mockResolvedValueOnce(okResponse({ user_name: 'a', nest: { order_id: 1 } }));

    await expect(post('https://api.example.com/things', { userName: 'a' })).resolves.toEqual({
      userName: 'a',
      nest: { orderId: 1 },
    });
  });

  it('4xx → BadRequestException（message=参数异常，上游错误 body 进 errorMessage）', async () => {
    mockedFetch.mockResolvedValueOnce({ ok: false, status: 422, statusText: 'Unprocessable Entity', json: async () => ({ error: 'bad' }) } as unknown as Response);

    let caught: unknown;
    try {
      await get('https://api.example.com/things');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BadRequestException);
    const response = (caught as { getResponse: () => { message: string; errorMessage: string } }).getResponse();
    expect(response.message).toBe('参数异常');
    expect(response.errorMessage).toBe(JSON.stringify({ error: 'bad' }));
  });

  it('5xx → InternalServerErrorException', async () => {
    mockedFetch.mockResolvedValueOnce({ ok: false, status: 502, statusText: 'Bad Gateway', json: async () => ({}) } as unknown as Response);

    await expect(get('https://api.example.com/things')).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('网络故障（fetch reject）→ ServiceUnavailableException', async () => {
    mockedFetch.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(get('https://api.example.com/things')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('响应体不是对象/数组（如纯字符串）→ InternalServerErrorException（解析形态守卫）', async () => {
    mockedFetch.mockResolvedValueOnce(okResponse('plain text'));

    await expect(get('https://api.example.com/things')).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('objectToQueryString：数组展开多值，null/undefined 跳过', () => {
    expect(objectToQueryString({ a: 1, b: ['x', 'y'], c: undefined, d: null })).toBe('a=1&b=x&b=y');
  });
});

it('never logs outgoing credentials or request bodies', async () => {
  const log = vi.spyOn(Logger, 'debug').mockImplementation(() => {});
  try {
    mockedFetch.mockResolvedValueOnce(okResponse({}));
    await post('https://example.org', { secret: 'private-body' });
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-body');
  } finally {
    log.mockRestore();
  }
});
