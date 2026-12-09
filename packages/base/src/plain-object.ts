export type PlainObject = Record<string, unknown>;

export function isPlainObject(data: unknown): data is PlainObject {
  if (data === null || typeof data !== 'object') {
    return false;
  }

  return Object.getPrototypeOf(data) === Object.prototype;
}

export function isPlainObjectArray(data: unknown): data is readonly PlainObject[] {
  return Array.isArray(data) && data.every((item) => isPlainObject(item));
}

export function isPlainObjectOrArray(data: unknown): data is PlainObject | readonly PlainObject[] {
  return isPlainObject(data) || isPlainObjectArray(data);
}

export function toPlainObjectRecord<T extends object>(value: T): PlainObject {
  return { ...value } as PlainObject;
}
