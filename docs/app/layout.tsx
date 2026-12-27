import type { Metadata } from "next";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import type { ReactNode } from "react";
import { Provider } from "@/components/provider";
import { basePath, repositoryUrl, siteDescription, siteName, siteOrigin } from "@/lib/site";
import { source } from "@/lib/source";
import "./global.css";

export const metadata: Metadata = {
  metadataBase: new URL(`${siteOrigin}${basePath}/`),
  title: { default: siteName, template: `%s | ${siteName}` },
  description: siteDescription,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <Provider>
          <DocsLayout
            tree={source.getPageTree()}
            nav={{ title: siteName }}
            githubUrl={repositoryUrl}
          >
            {children}
          </DocsLayout>
        </Provider>
      </body>
    </html>
  );
}
