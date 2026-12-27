import { createMDX } from "fumadocs-mdx/next";
import { site } from "./site.config.mjs";

/** @type {import('next').NextConfig} */
const config = {
  output: "export",
  basePath: site.basePath,
  trailingSlash: true,
  reactStrictMode: true,
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: { unoptimized: true },
  env: {
    NEXT_PUBLIC_ORIGIN: site.origin,
    NEXT_PUBLIC_BASE_PATH: site.basePath,
    NEXT_PUBLIC_REPOSITORY_URL: site.repositoryUrl,
  },
  turbopack: { root: import.meta.dirname },
};

export default createMDX()(config);
