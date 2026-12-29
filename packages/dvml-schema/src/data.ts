/**
 * 数据获取标准（Data Fetching Standard，原方案 §21 数据绑定 / §84 request 数据源）。
 *
 * 组件、共享渲染器与各端平台实现只依赖本标准，彼此不直接依赖：
 * - 获取：`DvmlDataRequest`（method/url/超时）；
 * - 成功失败：`DvmlDataResult` 信封——失败是值（`{ ok:false, error }`）而不是异常；
 * - 异步：`DvmlDataStatus` 生命周期（loading/success/empty/error + retry），
 *   组件消费 `DvmlDataSnapshot`，不自行管理请求状态。
 *
 * 平台侧实现 `DvmlDataSourceResolver`（按数据源类型取数）与可选的
 * `DvmlDataFetcher`（底层 HTTP 通道）；错误一律映射为标准错误码。
 */

import type { DvmlFeedItem, PageDataSource } from './types.js';

// ---------- 获取 ----------

/** 标准请求方法（V1 仅 GET；POST/带参属 V2 扩展） */
export type DvmlDataMethod = 'GET';

/** 标准取数请求：url 已是最终地址（绝对或端内拼好 base 的路径） */
export interface DvmlDataRequest {
  url: string;
  method?: DvmlDataMethod;
  /** 缺省 15000ms */
  timeoutMs?: number;
}

// ---------- 成功失败 ----------

/** 标准错误码：跨端语义一致，组件据此决定文案与是否可重试 */
export type DvmlDataErrorCode = 'NETWORK_ERROR' | 'TIMEOUT' | 'HTTP_ERROR' | 'BAD_PAYLOAD' | 'ABORTED' | 'UNSUPPORTED';

export interface DvmlDataError {
  code: DvmlDataErrorCode;
  /** 面向开发的补充信息（不直接展示给用户） */
  message?: string;
  /** HTTP_ERROR 时的状态码 */
  httpStatus?: number;
}

/**
 * 标准结果信封：成功 `{ ok:true, data, fetchedAt }`；失败 `{ ok:false, error }`。
 * 平台实现**优先返回失败值**；异常兜底由渲染器统一映射，不应作为常规失败路径。
 */
export type DvmlDataResult<T> = { ok: true; data: T; fetchedAt: number } | { ok: false; error: DvmlDataError };

// ---------- 异步生命周期 ----------

/** 标准生命周期：loading → success | empty | error（error 可 retry） */
export type DvmlDataStatus = 'loading' | 'success' | 'empty' | 'error';

/** 组件消费的异步快照：状态 + 数据 + 错误 + 重试，状态机由渲染器托管 */
export interface DvmlDataSnapshot<T> {
  status: DvmlDataStatus;
  /** success/empty 时为条目数组；loading/error 时为 null */
  data: T | null;
  /** 仅 error 时非空 */
  error: DvmlDataError | null;
  retry: () => void;
}

// ---------- 平台实现接口 ----------

/**
 * 数据源解析通道（组件唯一依赖）：按数据源定义取数并返回标准信封。
 * contentFeed/request 都走这一条通道，组件不感知数据源类型差异。
 */
export type DvmlDataSourceResolver = (source: PageDataSource) => Promise<DvmlDataResult<Array<DvmlFeedItem>>>;
