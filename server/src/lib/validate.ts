import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';

/** Validates `req.body` against a Zod schema and returns field-level errors on failure. */
export function validateBody<T extends ZodTypeAny>(schema: T) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: formatZodError(parsed.error),
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    req.body = parsed.data;
    return next();
  };
}

export function formatZodError(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return 'Invalid request payload.';
  const field = first.path.length ? `${first.path.join('.')}: ` : '';
  return `${field}${first.message}`;
}
