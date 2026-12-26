import {
  BundleInvalidError,
  DuplicateError,
  InvalidStateError,
  NotFoundError,
  VersionConflictError,
} from '@izhinga/database';
import { requestIdFrom } from '@izhinga/observability';
import { ZodError, type ZodType } from 'zod';
import { getLogger } from './runtime';

const MAX_BODY_BYTES = 16 * 1024;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export interface RouteContext {
  req: Request;
  requestId: string;
  params: Record<string, string>;
}

type NextRouteArg = { params: Promise<Record<string, string>> };

function respond(body: unknown, status: number, requestId: string, extra: HeadersInit = {}) {
  const headers = new Headers(extra);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Request-Id', requestId);
  if (body === undefined) return new Response(null, { status, headers });
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers });
}

export function ok(ctx: RouteContext, body: unknown, status = 200, headers: HeadersInit = {}) {
  return respond(body, status, ctx.requestId, headers);
}

export function noContent(ctx: RouteContext, headers: HeadersInit = {}) {
  return respond(undefined, 204, ctx.requestId, headers);
}

/** Wraps a route handler: request id, same-origin check for writes, stable error envelope. */
export function route(
  handler: (ctx: RouteContext) => Promise<Response>,
  options: { crossOrigin?: boolean } = {},
) {
  return async (req: Request, routeArg?: NextRouteArg): Promise<Response> => {
    const requestId = requestIdFrom(req.headers.get('x-request-id'));
    try {
      if (!options.crossOrigin) assertSameOriginForWrites(req);
      return await handler({ req, requestId, params: (await routeArg?.params) ?? {} });
    } catch (err) {
      if (err instanceof ApiError) {
        return respond(
          { error: { code: err.code, message: err.message, requestId, retryable: err.retryable } },
          err.status,
          requestId,
          err.headers,
        );
      }
      if (err instanceof NotFoundError) {
        return respond(
          { error: { code: 'NOT_FOUND', message: 'Not found.', requestId, retryable: false } },
          404,
          requestId,
        );
      }
      if (err instanceof DuplicateError) {
        return respond(
          {
            error: {
              code: 'DUPLICATE',
              message: 'This entry already exists.',
              requestId,
              retryable: false,
            },
          },
          409,
          requestId,
        );
      }
      if (err instanceof InvalidStateError) {
        return respond(
          {
            error: {
              code: 'INVALID_STATE',
              message:
                err.reason ?? 'This action is not available for the job in its current state.',
              requestId,
              retryable: false,
            },
          },
          409,
          requestId,
        );
      }
      if (err instanceof VersionConflictError) {
        return respond(
          {
            error: {
              code: 'VERSION_CONFLICT',
              message: 'Someone else changed this entry. Reload and try again.',
              requestId,
              retryable: false,
            },
          },
          409,
          requestId,
        );
      }
      if (err instanceof BundleInvalidError) {
        return respond(
          {
            error: {
              code: 'BUNDLE_INVALID',
              message: 'The rules cannot be published yet. Fix the problems listed.',
              requestId,
              retryable: false,
              problems: err.problems.slice(0, 100),
            },
          },
          422,
          requestId,
        );
      }
      if (err instanceof ZodError) {
        return respond(
          {
            error: {
              code: 'INVALID_REQUEST',
              message: 'Check the highlighted fields and try again.',
              requestId,
              retryable: false,
              fieldErrors: Object.fromEntries(
                err.issues.map((i) => [i.path.join('.') || 'form', i.message]),
              ),
            },
          },
          400,
          requestId,
        );
      }
      // Log the error class only: messages from drivers can contain connection details.
      getLogger().error({
        event: 'UNHANDLED_ROUTE_ERROR',
        requestId,
        errorName: (err as Error)?.name,
      });
      return respond(
        {
          error: { code: 'INTERNAL', message: 'Something went wrong.', requestId, retryable: true },
        },
        500,
        requestId,
      );
    }
  };
}

function assertSameOriginForWrites(req: Request): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  let originHost: string | undefined;
  try {
    originHost = origin ? new URL(origin).host : undefined;
  } catch {
    originHost = undefined;
  }
  if (!originHost || !host || originHost !== host) {
    throw new ApiError(403, 'CROSS_ORIGIN_BLOCKED', 'Cross-origin request refused.');
  }
}

export async function readJson<T>(
  req: Request,
  schema: ZodType<T>,
  maxBytes = MAX_BODY_BYTES,
): Promise<T> {
  if (!req.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON.');
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new ApiError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'INVALID_REQUEST', 'Request is invalid.');
  }
  return schema.parse(parsed);
}

export function clientIp(req: Request): string {
  // Behind Nginx the first x-forwarded-for entry is the client. Direct access falls back to "unknown".
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

export function readQuery<T>(req: Request, schema: ZodType<T>): T {
  return schema.parse(Object.fromEntries(new URL(req.url).searchParams));
}

export function idParam(ctx: RouteContext): string {
  const id = ctx.params.id ?? '';
  if (!/^[a-f0-9]{24}$/.test(id)) throw new ApiError(404, 'NOT_FOUND', 'Not found.');
  return id;
}
