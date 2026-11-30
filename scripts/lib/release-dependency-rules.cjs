/**
 * Règles de release pour les commits de dépendances.
 *
 * - `deps` (prod, image Docker) : patch, via commit-analyzer.
 * - `ci(deps)` (GitHub Actions, préfixe Dependabot) : pas de release, les
 *   actions n'entrent pas dans l'image.
 * - `deps-dev` : pas de release. Elles sont copiées dans l'image (le runner
 *   embarque tout node_modules) mais ne sont jamais exécutées. Exceptions :
 *   les devDeps qui génèrent des assets livrés (CSS Tailwind dans
 *   `.next/static`) ou qui tournent au démarrage du conteneur (CLI Prisma
 *   lancée par docker-entrypoint.sh).
 */

/** devDeps dont la mise à jour change le comportement de l'image. */
const RELEASING_DEV_DEPENDENCIES = new Set([
  "tailwindcss",
  "@tailwindcss/postcss",
  "postcss",
  "prisma",
]);

const DEV_DEPENDENCY_HEADER = /^(build|chore)\(deps-dev\)!?:/;

/**
 * Noms extraits du pied `updated-dependencies` des commits Dependabot.
 * @param {string} message
 * @returns {string[]}
 */
function parseUpdatedDependencyNames(message) {
  return [...message.matchAll(/^- dependency-name: (.+)$/gm)].map(([, name]) =>
    // YAML : les noms scopés (`@scope/pkg`) sont entre guillemets.
    name.trim().replace(/^(["'])(.*)\1$/, "$2")
  );
}

/**
 * Un commit `deps-dev` qui touche une devDep ayant un effet sur l'image.
 * Les commits sans pied Dependabot sont repérés par le nom dans le message.
 * @param {string} message Message brut du commit.
 */
function isReleasingDevDependencyCommit(message) {
  if (!DEV_DEPENDENCY_HEADER.test(message)) return false;
  const names = parseUpdatedDependencyNames(message);
  if (names.length > 0) return names.some((name) => RELEASING_DEV_DEPENDENCIES.has(name));
  return [...RELEASING_DEV_DEPENDENCIES].some((name) =>
    new RegExp(`(^|[\\s\`'"])${name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([\\s\`'",]|$)`, "m").test(
      message
    )
  );
}

/**
 * Plugin semantic-release (étape analyzeCommits). Combiné avec
 * commit-analyzer : semantic-release retient le type de release le plus élevé.
 */
const devDependencyReleaseAnalyzer = {
  analyzeCommits(_pluginConfig, { commits, logger }) {
    const releasing = commits.filter((commit) => isReleasingDevDependencyCommit(commit.message));
    if (releasing.length === 0) return null;
    for (const commit of releasing) {
      logger.log("Dev dependency commit %s affects the image: patch release", commit.hash);
    }
    return "patch";
  },
};

module.exports = {
  RELEASING_DEV_DEPENDENCIES,
  parseUpdatedDependencyNames,
  isReleasingDevDependencyCommit,
  devDependencyReleaseAnalyzer,
};
