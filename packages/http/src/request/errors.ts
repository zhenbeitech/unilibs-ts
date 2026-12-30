export interface ApiErrorPayload {
  code?: number | string;
  message?: string;
  msg?: string;
  error?: string;
  [key: string]: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly payload: ApiErrorPayload | unknown;

  constructor(status: number, payload: ApiErrorPayload | unknown, fallbackMessage?: string) {
    const errorPayload = payload as ApiErrorPayload;
    super(
      errorPayload?.message ??
        errorPayload?.msg ??
        errorPayload?.error ??
        fallbackMessage ??
        `API error: ${status}`
    );
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}
