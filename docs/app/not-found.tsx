import Link from "next/link";
import { DocsBody, DocsPage, DocsTitle } from "fumadocs-ui/layouts/docs/page";

export default function NotFound() {
  return (
    <DocsPage>
      <DocsTitle>Page not found</DocsTitle>
      <DocsBody>
        <p>
          Search with the box in the menu, or go to the <Link href="/">first page</Link>.
        </p>
      </DocsBody>
    </DocsPage>
  );
}
