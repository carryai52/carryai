import { z } from "zod"

export const threadsStringSchema = z
  .union([z.string(), z.number(), z.bigint()])
  .transform((value) => String(value))
  .pipe(z.string().min(1))

export const threadsPositiveIntSchema = z.preprocess(
  (value) => typeof value === "string" ? Number(value) : value,
  z.number().int().positive(),
)

export const shortTokenSchema = z.object({ access_token: z.string().min(1), user_id: threadsStringSchema }).passthrough()
export const longTokenSchema = z.object({ access_token: z.string().min(1), expires_in: threadsPositiveIntSchema }).passthrough()
export const profileSchema = z.object({ id: threadsStringSchema, username: threadsStringSchema.optional().nullable() }).passthrough()
export const containerSchema = z.object({ id: threadsStringSchema }).passthrough()
export const publishedPostSchema = z.object({ id: threadsStringSchema }).passthrough()
export const publishedPostDetailsSchema = z.object({ id: threadsStringSchema, permalink: z.string().url().optional().nullable() }).passthrough()
export const threadsSearchResultSchema = z
  .object({
    id: threadsStringSchema,
    permalink: z.string().url().optional().nullable(),
    username: threadsStringSchema.optional().nullable(),
    text: z.string().optional().nullable(),
    timestamp: z.string().optional().nullable(),
    shortcode: threadsStringSchema.optional().nullable(),
  })
  .passthrough()
export const threadsSearchSchema = z.object({ data: z.array(threadsSearchResultSchema).optional().default([]) }).passthrough()
