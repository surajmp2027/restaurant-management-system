import type { NextFunction, Request, RequestHandler, Response } from 'express';

export const asyncRoute = (
  handler: (req: Request, res: Response, next: NextFunction) => unknown,
): RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
