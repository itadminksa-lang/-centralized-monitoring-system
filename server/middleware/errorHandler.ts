/**
 * Central Control Plane API — Centralized Error Handling & Response Formatting
 * 
 * Enforces standardized error payloads:
 * {
 *   "error": {
 *     "code": "ERROR_CODE",
 *     "message": "Safe human-readable message"
 *   }
 * }
 * 
 * Guarantees zero leakage of stack traces, database credentials, SQL statements,
 * or server secrets in production responses.
 */

import { Request, Response, NextFunction } from 'express';
import { ServerConfig, loadServerConfig } from '../config/index.js';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static badRequest(message: string, details?: unknown): ApiError {
    return new ApiError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message = 'Authentication credentials required'): ApiError {
    return new ApiError(401, 'UNAUTHORIZED', message);
  }

  static forbidden(message = 'Access forbidden'): ApiError {
    return new ApiError(403, 'FORBIDDEN', message);
  }

  static notFound(message = 'Resource not found'): ApiError {
    return new ApiError(404, 'NOT_FOUND', message);
  }

  static methodNotAllowed(message = 'HTTP method not supported for this endpoint'): ApiError {
    return new ApiError(405, 'METHOD_NOT_ALLOWED', message);
  }

  static conflict(message = 'Resource conflict'): ApiError {
    return new ApiError(409, 'CONFLICT', message);
  }

  static payloadTooLarge(message = 'Request payload exceeds maximum allowed size'): ApiError {
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', message);
  }

  static internal(message = 'An unexpected internal error occurred'): ApiError {
    return new ApiError(500, 'INTERNAL_SERVER_ERROR', message);
  }
}

/**
 * Catches unhandled routes under /api and returns a structured 404.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(404, 'NOT_FOUND', `Cannot ${req.method} ${req.originalUrl || req.url}`));
}

/**
 * Sanitizes potentially sensitive details from error messages.
 */
function sanitizeErrorMessage(msg: string): string {
  return msg
    .replace(/postgresql:\/\/[^\s@]+:[^\s@]+@[^\s/]+/gi, 'postgresql://[REDACTED]')
    .replace(/(password|secret|token|key|pwd)=[^\s&;]+/gi, '$1=[REDACTED]');
}

/**
 * Creates centralized Express error-handling middleware with environment configuration.
 */
export function createErrorHandler(config: ServerConfig) {
  const isProduction = config.nodeEnv === 'production';

  return (err: any, _req: Request, res: Response, _next: NextFunction): void => {
    // 1. Handle JSON parse errors from body-parser
    if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400 && 'body' in err) {
      res.status(400).json({
        error: {
          code: 'MALFORMED_JSON',
          message: 'Malformed JSON syntax in request body',
        },
      });
      return;
    }

    // 1b. Handle malformed percent-encoded route parameters (Express decode_param URIError)
    if (err instanceof URIError || err?.name === 'URIError') {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid URL encoding in request parameter',
        },
      });
      return;
    }

    // 2. Handle Payload Too Large errors
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds allowed limit',
        },
      });
      return;
    }

    // 3. Handle explicit ApiError instances
    if (err instanceof ApiError) {
      const responseBody: Record<string, unknown> = {
        error: {
          code: err.code,
          message: sanitizeErrorMessage(err.message),
        },
      };
      if (err.details && !isProduction) {
        (responseBody.error as Record<string, unknown>).details = err.details;
      }
      res.status(err.statusCode).json(responseBody);
      return;
    }

    // 4. Handle unexpected generic errors (500)
    // In production, always return the generic safe message.
    // In non-production, sanitize any sensitive substrings.
    const safeMessage = isProduction
      ? 'An unexpected internal server error occurred'
      : sanitizeErrorMessage(err.message || 'Internal server error');

    // Safe server-side diagnostic logging (omits stack trace in production)
    if (config.nodeEnv !== 'test') {
      console.error('[API ERROR] Unhandled server exception:', {
        name: err.name,
        message: sanitizeErrorMessage(err.message || ''),
        ...(isProduction ? {} : { stack: err.stack }),
      });
    }

    res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: safeMessage,
      },
    });
  };
}

/**
 * Backward-compatible default error handler using runtime configuration.
 */
export const errorHandler = createErrorHandler(loadServerConfig());
