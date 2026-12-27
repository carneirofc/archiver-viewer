import { Card, type CardProps } from "fumadocs-ui/components/card";
import { Step, Steps } from "fumadocs-ui/components/steps";
import defaultComponents, { createRelativeLink } from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { Picture, Recording } from "@/components/media";
import { source } from "@/lib/source";

type SitePage = NonNullable<ReturnType<typeof source.getPage>>;

export function mdxComponentsFor(page: SitePage) {
  const RelativeCard = ({ href, ...card }: CardProps) => (
    <Card {...card} href={href && source.resolveHref(href, page)} />
  );

  return {
    ...defaultComponents,
    Picture,
    Recording,
    Step,
    Steps,
    Card: RelativeCard,
    a: createRelativeLink(source, page),
  } satisfies MDXComponents;
}
