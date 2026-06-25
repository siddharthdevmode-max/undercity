
import { Request, Response, NextFunction } from "express";
import { ZodSchema, ZodError, z }          from "zod";
import { ValidationError }                 from "../utils/errors";


const MAX_BODY_KEYS  = 200;
const MAX_BODY_DEPTH = 10;


function countKeys(obj: unknown, depth = 0): number {
  if (depth > MAX_BODY_DEPTH) return MAX_BODY_KEYS + 1;
  if (typeof obj !== "object" || obj === null) return 0;
  if (Array.isArray(obj)) {
    return obj.reduce((acc: number, item) => acc + countKeys(item, depth + 1), 0);
  }
  const keys = Object.keys(obj);
  return keys.length + keys.reduce(
    (acc, key) => acc + countKeys((obj as Record<string, unknown>)[key], depth + 1),
    0
  );
}


function formatZodErrors(err: ZodError): Array<{ field: string; message: string }> {
  return err.issues.map((issue) => {
    const rawPath = issue.path.join(".");
    const field   = rawPath.replace(/^(body|params|query)\.?/, "") || "request";
    return { field, message: issue.message };
  });
}


export type ValidatedInput<T extends ZodSchema> = z.output<T>;


export const validate = <T extends ZodSchema>(schema: T) => {
  return (req: Request, _res: Response, next: NextFunction): void => {

    if (req.body && typeof req.body === "object") {
      const keyCount = countKeys(req.body);
      if (keyCount > MAX_BODY_KEYS) {
        next(new ValidationError(
          "Request body is too complex",
          [{ field: "body", message: `Too many fields (max ${MAX_BODY_KEYS})` }]
        ));
        return;
      }
    }

    const result = schema.safeParse({
      body:   req.body,
      params: req.params,
      query:  req.query,
    });

    if (!result.success) {
      next(new ValidationError("Invalid request data", formatZodErrors(result.error)));
      return;
    }

    const parsed = result.data as {
      body?:   Record<string, unknown>;
      params?: Record<string, unknown>;
      query?:  Record<string, unknown>;
    };

    if (parsed.body   !== undefined) req.body   = parsed.body;

    if (parsed.params !== undefined) {
      for (const [k, v] of Object.entries(parsed.params)) {
        (req.params as Record<string, unknown>)[k] = v;
      }
    }

    if (parsed.query  !== undefined) Object.assign(req.query, parsed.query);

    next();
  };
};


export const validateBody = <T extends ZodSchema>(schema: T) =>
  validate(z.object({ body: schema }));

export const validateQuery = <T extends ZodSchema>(schema: T) =>
  validate(z.object({ query: schema }));

export const validateParams = <T extends ZodSchema>(schema: T) =>
  validate(z.object({ params: schema }));
