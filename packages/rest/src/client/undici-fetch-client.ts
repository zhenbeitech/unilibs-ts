import { BadRequestException, InternalServerErrorException, Logger, ServiceUnavailableException } from '@nestjs/common';
// errors
import type { CustomHttpError } from '../error/custom-http-error.ts';
// utils
import { isPlainObjectOrArray } from '@zhenbei/unilibs-ts-base';
import camelcaseKeys from 'camelcase-keys';
import snakecaseKeys from 'snakecase-keys';
import { fetch } from 'undici';
import type { RequestInit, Response } from 'undici';

/**
 * 出站 undici fetch 客户端（REST_API_STANDARD §一.2 三层同批：客户端方向的 wire 纪律）
 *
 * 与服务端方向（RequestCamelizePipe / ResponseSnakifyInterceptor）组成闭环：
 * - 出站请求体 camelCase → snake_case（post/patch/put 默认开启，`snakecase = false` 关闭）
 * - 入站响应体 snake_case → camelCase（deep）
 * - 错误统一映射为 Nest 异常（CustomHttpError 形态）：网络故障 503、4xx 400、5xx 500，
 *   原始错误 body 序列化进 errorMessage 供上层排障
 *
 * 首次抽取来源（2026-10-07）：两个内部 NestJS 服务的同源
 * `src/utils/undici-fetch-client.ts`，API 原样保留（get/post/patch/put/del/objectToQueryString）。
 */

async function request<T>(url: string | URL, config: RequestInit): Promise<T> {
  // update header
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  config.headers = { ...config.headers, ...headers };

  // 打印一个日志供参考：
  Logger.debug('===============request==config:::', JSON.stringify(config));

  let response: Response;

  try {
    response = await fetch(url, config);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorStack = err instanceof Error ? err.stack : undefined;
    Logger.error('fetch 出错了err.stack=', errorStack);
    Logger.error('fetch 出错了:err=', err);

    const httpError: CustomHttpError = {
      message: '请求出错了',
      errorMessage,
    };

    throw new ServiceUnavailableException(httpError);
  }

  if (!response.ok) {
    const httpError: CustomHttpError = {
      httpStatusCode: response.status,
      message: '请求出错了',
      errorMessage: '请求出错了',
    };

    if (response.status >= 400 && response.status < 500) {
      const obj = await response.json();
      Logger.error('=======response.status据：', JSON.stringify(obj));
      Logger.error(`response.status:: ${response.status}`);

      // 把上游原始错误 body 序列化进 errorMessage，方便上层 catch 调试
      throw new BadRequestException({
        httpStatusCode: response.status,
        message: '参数异常',
        errorMessage: JSON.stringify(obj),
      });
    } else {
      httpError.message = response.statusText;

      try {
        const obj = await response.json();
        Logger.error('=======请求访问的原始数据：', JSON.stringify(obj));
      } catch (error) {
        throw new InternalServerErrorException(error);
      }

      throw new InternalServerErrorException(httpError);
    }
  }

  let jsonData;

  try {
    const jsonDataOri = await response.json();
    if (isPlainObjectOrArray(jsonDataOri)) {
      // 使用 camelData
      jsonData = camelcaseKeys(jsonDataOri, { deep: true }) as T;
    } else {
      // 处理错误情况
      const httpError: CustomHttpError = {
        message: '请求数据解析出错了',
        errorMessage: '请求数据解析出错了',
      };

      throw new InternalServerErrorException(httpError);
    }
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    Logger.error(errorMessage);

    const httpError: CustomHttpError = {
      message: '请求数据解析出错了',
      errorMessage,
    };

    throw new InternalServerErrorException(httpError);
  }

  // may error if there is no body, return empty array
  return jsonData;
}

export async function get<T>(path: string | URL, config?: RequestInit): Promise<T> {
  const requestInit = { method: 'get', ...config };

  return await request<T>(path, requestInit);
}

export async function post<T, U>(path: string | URL, body: T, snakecase = true, config?: RequestInit): Promise<U> {
  const snakecaseBody = snakecase && isPlainObjectOrArray(body) ? snakecaseKeys(body) : body;

  const requestInit = { method: 'post', body: JSON.stringify(snakecaseBody), ...config };

  return await request<U>(path, requestInit);
}

export async function patch<T, U>(path: string | URL, body: T, config?: RequestInit, snakecase = true): Promise<U> {
  const snakecaseBody = snakecase && isPlainObjectOrArray(body) ? snakecaseKeys(body) : body;
  const requestInit = { method: 'PATCH', body: JSON.stringify(snakecaseBody), ...config };

  return await request<U>(path, requestInit);
}

export async function put<T, U>(path: string | URL, body: T, config?: RequestInit, snakecase = true): Promise<U> {
  const snakecaseBody = snakecase && isPlainObjectOrArray(body) ? snakecaseKeys(body) : body;
  const requestInit = { method: 'put', body: JSON.stringify(snakecaseBody), ...config };

  return await request<U>(path, requestInit);
}

export async function del<T>(path: string | URL, config?: RequestInit): Promise<T> {
  const requestInit = { method: 'delete', ...config };

  return await request<T>(path, requestInit);
}

export function objectToQueryString(obj: Record<string, unknown>): string {
  const params: string[] = [];

  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const value = obj[key];

      if (Array.isArray(value)) {
        value.forEach((item) => {
          params.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(item))}`);
        });
      } else if (value !== undefined && value !== null) {
        params.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
      }
    }
  }

  return params.join('&');
}
