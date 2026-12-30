import { expect, it } from 'vitest';
import { ApiError, buildRequestHeaders } from './index.js';
it('exposes the shared adapter error and header builder', () => {
  expect(buildRequestHeaders({}, 'test')).toMatchObject({ Authorization: 'Bearer test' });
  expect(new ApiError(401, { message: 'test' })).toMatchObject({ status: 401, message: 'test' });
});
