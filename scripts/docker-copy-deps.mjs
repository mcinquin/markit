#!/usr/bin/env node
/**
 * Copie dans <dest>/node_modules les paquets donnés et toutes leurs
 * dépendances de prod, résolues depuis package-lock.json (versions et
 * overrides du lockfile, imbrication node_modules respectée).
 *
 * Usage (étape builder du Dockerfile) :
 *   node scripts/docker-copy-deps.mjs <dest> <paquet>...
 *
 * Sert à embarquer la CLI Prisma (migrations + seed de l'entrypoint) à côté du
 * build standalone de Next.js, dont le traçage n'inclut que l'app.
 */
import fs from "node:fs";
import path from "node:path";

const [dest, ...roots] = process.argv.slice(2);
if (!dest || roots.length === 0) {
  console.error("Usage: node scripts/docker-copy-deps.mjs <dest> <package>...");
  process.exit(1);
}

const { packages } = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));

/** Résout `name` depuis le paquet `from` comme Node (remontée des node_modules). */
function resolvePackage(from, name) {
  let base = from;
  for (;;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (packages[candidate]) return candidate;
    if (!base) return null;
    const index = base.lastIndexOf("/node_modules/");
    base = index === -1 ? "" : base.slice(0, index);
  }
}

/** Dépendances à embarquer : deps, optionnelles et peers non optionnelles. */
function getDependencyNames(entry) {
  const requiredPeers = Object.keys(entry.peerDependencies ?? {}).filter(
    (name) => !entry.peerDependenciesMeta?.[name]?.optional
  );
  return [
    ...Object.keys(entry.dependencies ?? {}),
    ...Object.keys(entry.optionalDependencies ?? {}),
    ...requiredPeers,
  ];
}

const selected = new Set();
const stack = roots.map((name) => {
  const location = resolvePackage("", name);
  if (!location) {
    console.error(`Package not found in package-lock.json: ${name}`);
    process.exit(1);
  }
  return location;
});

while (stack.length > 0) {
  const location = stack.pop();
  if (selected.has(location)) continue;
  selected.add(location);
  for (const name of getDependencyNames(packages[location])) {
    // Absente du lockfile = dépendance optionnelle d'une autre plateforme.
    const resolved = resolvePackage(location, name);
    if (resolved) stack.push(resolved);
  }
}

let copied = 0;
for (const location of selected) {
  // Optionnelle non installée sur cette plateforme (ex. binaire natif).
  if (!fs.existsSync(location)) continue;
  fs.cpSync(location, path.join(dest, location), { recursive: true, verbatimSymlinks: true });
  copied += 1;
}

// Client Prisma généré par `prisma generate` (hors lockfile).
if (fs.existsSync("node_modules/.prisma")) {
  fs.cpSync("node_modules/.prisma", path.join(dest, "node_modules/.prisma"), { recursive: true });
}

console.log(`Copied ${copied} packages to ${path.join(dest, "node_modules")}`);
