import { isPlainObject } from '@zhenbei/unilibs-base';
import type { Problem } from '@zhenbei/unilibs-rest';

export type StandardErrorBody = Problem;

/** Assert the public Problem envelope, including the extension members used by clients. */
export function assertStandardErrorBody(value: unknown, label = 'error body'): asserts value is Problem {
  const invalid = (field: string) => new Error(label + ': invalid Problem ' + field);
  if (!isPlainObject(value)) throw invalid('body');
  const status = value.status;
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 400 || status > 599) throw invalid('status');
  for (const field of ['type', 'title', 'detail', 'timestamp', 'code']) {
    if (typeof value[field] !== 'string' || !value[field].trim()) throw invalid(field);
  }
  if (typeof value.code !== 'string' || !/^[a-z][a-z0-9_]*$/.test(value.code)) throw invalid('code');
  if (typeof value.timestamp !== 'string' || !Number.isFinite(Date.parse(value.timestamp))) throw invalid('timestamp');
  for (const field of ['trace_id', 'instance', 'debug']) {
    if (field in value && (typeof value[field] !== 'string' || !value[field])) throw invalid(field);
  }
  if (
    'errors' in value &&
    (!Array.isArray(value.errors) ||
      !value.errors.every((item) => isPlainObject(item) && typeof item.pointer === 'string' && typeof item.code === 'string' && typeof item.message === 'string'))
  )
    throw invalid('errors');
  if (
    'upstream' in value &&
    (!isPlainObject(value.upstream) ||
      ('provider' in value.upstream && typeof value.upstream.provider !== 'string') ||
      ('http_status' in value.upstream && !Number.isInteger(value.upstream.http_status)))
  )
    throw invalid('upstream');
}
