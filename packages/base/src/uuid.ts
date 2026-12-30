/** RFC 4122 v4. Hosts without Web Crypto can inject their UUID source. */
export function newUuid(randomUUID: () => string = () => globalThis.crypto.randomUUID()): string {
  return randomUUID();
}
