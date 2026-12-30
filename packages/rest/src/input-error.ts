/** Invalid query input, mapped to HTTP 400 by server adapters. */
export class RestInputError extends Error {
  override readonly name = 'RestInputError';
}
