export function unwrap<T>(raw: unknown): T {
  const value = raw as { data?: T };
  return value?.data ?? (raw as T);
}

export function defaultTransformResponse<T>(raw: unknown): T {
  return raw as T;
}
