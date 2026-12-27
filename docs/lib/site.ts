export const siteName = "Archiver Viewer";

export const siteDescription =
  "How to use, install and develop Archiver Viewer, a web page to search, plot and export data from an EPICS Archiver Appliance.";

export const siteOrigin = process.env.NEXT_PUBLIC_ORIGIN ?? "";

export const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export const repositoryUrl = process.env.NEXT_PUBLIC_REPOSITORY_URL ?? "";

export const editUrl = (path: string) => `${repositoryUrl}/edit/next/docs/content/${path}`;
