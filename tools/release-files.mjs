/**
 * The release's module.json: the version from the tag and the download links of the GitHub repo.
 * Used by the release workflow, and by hand when GitHub Actions is stuck.
 *
 *   node tools/release-files.mjs v0.15.6 CptFanerka/tavern-dice
 *     -> dist/module.json (then zip it together with the module's folders, see docs/DEVELOPMENT.md)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [tag, repository] = process.argv.slice(2);
if (!/^v\d+\.\d+\.\d+/u.test(tag ?? "") || !/^[\w.-]+\/[\w.-]+$/u.test(repository ?? "")) {
  console.error("usage: node tools/release-files.mjs v1.2.3 owner/repo");
  process.exit(1);
}

const url = `https://github.com/${repository}`;
const manifest = JSON.parse(readFileSync("module.json", "utf8"));
manifest.version = tag.slice(1);
manifest.url = url;
manifest.manifest = `${url}/releases/latest/download/module.json`;
manifest.download = `${url}/releases/download/${tag}/module.zip`;
manifest.readme = `${url}#readme`;
manifest.bugs = `${url}/issues`;
manifest.changelog = `${url}/blob/main/CHANGELOG.md`;

mkdirSync("dist", { recursive: true });
writeFileSync("dist/module.json", `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`dist/module.json: version ${manifest.version}, download ${manifest.download}`);
