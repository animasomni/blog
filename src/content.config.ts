import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const posts = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/posts" }),
  schema: z.object({
    title: z.string(),
    published: z.coerce.date(),
    updated: z.coerce.date().optional(),
    description: z.string().optional().default(""),
    category: z.string().optional().default("notes"),
    tags: z.array(z.string()).optional().default([]),
    draft: z.boolean().optional().default(false),
    pinned: z.boolean().optional().default(false),
    author: z.string().optional(),
    licenseName: z.string().optional(),
    licenseUrl: z.string().optional(),
  }),
});

export const collections = { posts };
