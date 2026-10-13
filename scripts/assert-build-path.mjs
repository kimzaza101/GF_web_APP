import path from "node:path";

export function assertBuildPath(directory, label, repositoryRoot) {
  const resolvedDirectory = path.resolve(directory);
  const resolvedRepositoryRoot = path.resolve(repositoryRoot);

  const isHostedBuild =
    process.env.VERCEL === "1" ||
    process.env.CI?.toLowerCase() === "true" ||
    process.env.GITHUB_ACTIONS?.toLowerCase() === "true";

  if (isHostedBuild) {
    const relativePath = path.relative(
      resolvedRepositoryRoot,
      resolvedDirectory,
    );
    if (
      relativePath === ".." ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw new Error(`${label} must remain inside the Vercel project root.`);
    }
    return;
  }

  if (path.parse(resolvedDirectory).root.toUpperCase() !== "D:\\") {
    throw new Error(`${label} must stay on D:, received ${resolvedDirectory}`);
  }
}
