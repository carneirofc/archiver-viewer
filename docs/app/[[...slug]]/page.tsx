import type { Metadata } from "next";
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";
import { notFound } from "next/navigation";
import { mdxComponentsFor } from "@/components/mdx";
import { editUrl } from "@/lib/site";
import { source } from "@/lib/source";

interface Props {
  params: Promise<{ slug?: string[] }>;
}

const findPage = async ({ params }: Props) => source.getPage((await params).slug) ?? notFound();

export default async function Page(props: Props) {
  const page = await findPage(props);
  const { body: Content, toc } = await page.data.load();

  return (
    <DocsPage toc={toc} full={page.data.full}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <Content components={mdxComponentsFor(page)} />
      </DocsBody>
      <a className="text-fd-muted-foreground text-sm underline" href={editUrl(page.path)}>
        Edit this page on GitHub
      </a>
    </DocsPage>
  );
}

export const dynamicParams = false;

export const generateStaticParams = () => source.generateParams();

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slugs, data } = await findPage(props);
  const { title, description } = data;
  const isHome = slugs.length === 0;
  return {
    title: isHome ? { absolute: title } : title,
    description,
    openGraph: { title, description },
  };
}
