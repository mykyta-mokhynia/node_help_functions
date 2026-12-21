# First npm release

1. Confirm ownership of the npm scope using `npm whoami` and check the package name and version on the intended registry. If renaming, update imports, documentation and the lockfile.
2. Choose distribution terms. The placeholder `UNLICENSED` grants no open-source license. Update package metadata, lockfile and license file as appropriate. Include any new license file in the pack test.
3. Review the public package contents and repository links. Update the changelog date and installation instructions for the release.
4. From a clean checkout run `npm ci`, `npm test`, `npm run test:pack`, the isolated MySQL test described in README, and `npm audit`.
5. Run `npm publish --dry-run` and verify the scope, registry, public access, version and file list. Publish only after explicit release approval. CI does not publish.
