const {
  devDependencyReleaseAnalyzer,
} = require("./scripts/lib/release-dependency-rules.cjs");

/** @type {import('semantic-release').GlobalConfig} */
module.exports = {
  branches: ["main"],
  plugins: [
    [
      "@semantic-release/commit-analyzer",
      {
        preset: "angular",
        // Les deps de prod et l'image de base (chore(deps)) déclenchent un
        // patch. Les deps-dev ne déclenchent rien : jamais exécutées en prod.
        // Les GitHub Actions (ci(deps)) ne déclenchent rien non plus.
        releaseRules: [
          { type: "chore", scope: "deps", release: "patch" },
          { type: "chore", scope: "deps-dev", release: false },
        ],
      },
    ],
    // Exception : devDeps qui changent l'image (Tailwind/PostCSS, CLI Prisma)
    // → patch. Cf. scripts/lib/release-dependency-rules.cjs.
    devDependencyReleaseAnalyzer,
    [
      "@semantic-release/release-notes-generator",
      {
        preset: "angular",
        presetConfig: {
          types: [
            { type: "feat", section: "Features" },
            { type: "fix", section: "Bug Fixes" },
            { type: "perf", section: "Performance Improvements" },
            { type: "chore", section: "Dependencies", hidden: false },
          ],
        },
      },
    ],
    [
      "@semantic-release/npm",
      {
        npmPublish: false,
      },
    ],
    [
      "@semantic-release/git",
      {
        assets: [
          "CHANGELOG.md",
          "package.json",
          "package-lock.json",
        ],
        message:
          "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
      },
    ],
    "@semantic-release/github",
  ],
};
