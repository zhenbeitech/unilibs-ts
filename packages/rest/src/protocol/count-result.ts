/**
 * 计数信封（REST_API_STANDARD §六.3）：{"count":N}。
 */
export class CountResult {
  constructor(readonly count: number) {}
}
