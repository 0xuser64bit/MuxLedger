export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    requestId: string;
  };
}

/** Its message is public, so never put secrets or input in it. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function assetNotAccepted(): AppError {
  return new AppError('asset_not_accepted', 'This deployment does not accept that asset', 400);
}

export function errorResponse(code: string, message: string, requestId: string): ErrorResponse {
  return {
    error: {
      code,
      message,
      requestId,
    },
  };
}
