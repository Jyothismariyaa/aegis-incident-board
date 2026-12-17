// Builds the release zip: release/aegis-incident-board-<version>.zip
//
//   npm run release
//
// The zip holds exactly the committed source of the current commit (README, CHANGELOG,
// Dockerfile, docker-compose.yml and .env.example included). Files that are not committed,
// such as .env, node_modules and uploads, are never in it. It refuses to run with
// uncommitted changes, so the zip always matches a commit.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const name = `aegis-incident-board-${version}`;

if (git('status', '--porcelain')) {
  console.error('There are uncommitted changes. Commit them first, so the zip matches a commit.');
  process.exit(1);
}

mkdirSync('release', { recursive: true });
const out = `release/${name}.zip`;
git('archive', '--format=zip', `--prefix=${name}/`, '-o', out, 'HEAD');

const commit = git('rev-parse', '--short', 'HEAD');
const kb = Math.round(statSync(out).size / 1024);
console.log(`Created ${out} (${kb} KB) from commit ${commit}.`);
