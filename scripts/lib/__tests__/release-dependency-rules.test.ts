import rules from "../release-dependency-rules.cjs";

const { isReleasingDevDependencyCommit, parseUpdatedDependencyNames, devDependencyReleaseAnalyzer } =
  rules;

/** Message de commit Dependabot avec pied `updated-dependencies`. */
function dependabot(header: string, names: string[]) {
  const footer = names
    .map(
      (name) =>
        `- dependency-name: ${name}\n  dependency-version: 1.0.0\n  dependency-type: direct:development\n  update-type: version-update:semver-patch`
    )
    .join("\n");
  return `${header}\n\nBumps stuff.\n\n---\nupdated-dependencies:\n${footer}\n...\n\nSigned-off-by: dependabot[bot] <support@github.com>`;
}

const DEV_GROUP = "chore(deps-dev): bump the dev-tools group with 2 updates";

describe("parseUpdatedDependencyNames", () => {
  it("extracts and unquotes names from the Dependabot footer", () => {
    const message = dependabot(DEV_GROUP, ["jest", '"@tailwindcss/postcss"']);
    expect(parseUpdatedDependencyNames(message)).toEqual(["jest", "@tailwindcss/postcss"]);
  });

  it("returns an empty list without footer", () => {
    expect(parseUpdatedDependencyNames("chore(deps-dev): bump husky")).toEqual([]);
  });
});

describe("isReleasingDevDependencyCommit", () => {
  it.each([
    ["dev tooling group", dependabot(DEV_GROUP, ["jest", "eslint"]), false],
    ["typescript", dependabot("chore(deps-dev): bump typescript", ["typescript"]), false],
    ["tailwindcss", dependabot("chore(deps-dev): bump tailwindcss", ["tailwindcss"]), true],
    ["tailwind in dev group", dependabot(DEV_GROUP, ["jest", '"@tailwindcss/postcss"']), true],
    ["postcss", dependabot("chore(deps-dev): bump postcss", ["postcss"]), true],
    ["prisma CLI", dependabot("chore(deps-dev): bump prisma", ["prisma"]), true],
    ["prod scope (handled by commit-analyzer)", dependabot("chore(deps): bump zod", ["zod"]), false],
    ["manual prisma commit", "chore(deps-dev): bump prisma to 7.11", true],
    ["manual dev commit", "chore(deps-dev): bump husky", false],
    ["no false match on prefix", "chore(deps-dev): bump prisma-lint", false],
    ["GitHub Action", "ci(deps): bump actions/checkout from 5 to 6", false],
    ["feature commit", "feat(ui): tailwindcss tweaks", false],
  ])("%s", (_label, message, expected) => {
    expect(isReleasingDevDependencyCommit(message)).toBe(expected);
  });
});

describe("devDependencyReleaseAnalyzer", () => {
  const logger = { log: jest.fn() };

  it("returns patch when a commit affects the image", () => {
    const commits = [
      { hash: "a", message: dependabot(DEV_GROUP, ["eslint"]) },
      { hash: "b", message: dependabot(DEV_GROUP, ["prisma"]) },
    ];
    expect(devDependencyReleaseAnalyzer.analyzeCommits({}, { commits, logger })).toBe("patch");
  });

  it("returns null when only dev tooling changed", () => {
    const commits = [{ hash: "a", message: dependabot(DEV_GROUP, ["eslint"]) }];
    expect(devDependencyReleaseAnalyzer.analyzeCommits({}, { commits, logger })).toBeNull();
  });
});
