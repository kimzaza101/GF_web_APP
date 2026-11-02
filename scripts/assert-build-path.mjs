import path from "node:path";

export function assertBuildPath(directory, label, repositoryRoot) {
  const resolvedDirectory = path.resolve(directory);
  const resolvedRepositoryRoot = path.resolve(repositoryRoot);

  // The D: rule (D15) is for the Windows dev PC; Linux container builds use the repo boundary.
  const isHostedBuild =
    process.platform !== "win32" ||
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
