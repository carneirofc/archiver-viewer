const repository = process.env.GITHUB_REPOSITORY ?? "carneirofc/archiver-viewer-next";
const [owner = "", name = ""] = repository.split("/");

export const site = {
  origin: `https://${owner}.github.io`,
  basePath: `/${name}`,
  repositoryUrl: `https://github.com/${repository}`,
};
