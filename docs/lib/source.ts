import { loader } from "fumadocs-core/source";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";
import { z } from "zod";

const pages = defineDocs({
  dir: "content",
  docs: {
    schema: pageSchema.extend({
      title: z.string().min(1),
      description: z.string().min(1),
    }),
  },
  meta: { schema: metaSchema },
});

export const source = loader(pages.toFumadocsSource(), { baseUrl: "/" });
