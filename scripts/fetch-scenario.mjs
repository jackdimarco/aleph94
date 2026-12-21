import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const RELEASE_BASE =
  'https://github.com/Aleph-One-Marathon/alephone/releases/download/release-20260930';

const SCENARIOS = [
  {
    title: 'Classic Marathon',
    filename: 'Marathon-Data.zip',
    url: `${RELEASE_BASE}/Marathon-20260930-Data.zip`,
  },
  {
    title: 'Marathon 2: Durandal',
    filename: 'Marathon2-Data.zip',
    url: `${RELEASE_BASE}/Marathon2-20260930-Data.zip`,
  },
  {
    title: 'Marathon Infinity',
    filename: 'MarathonInfinity-Data.zip',
    url: `${RELEASE_BASE}/MarathonInfinity-20260930-Data.zip`,
  },
];

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = path.join(rootDir, 'web', 'public', 'scenarios');
fs.mkdirSync(targetDir, { recursive: true });

for (const scenario of SCENARIOS) {
  const targetPath = path.join(targetDir, scenario.filename);
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
    console.log(`Scenario archive already present: ${targetPath}`);
    continue;
  }

  console.log(`Downloading ${scenario.title} archive from ${scenario.url}...`);
  const response = await fetch(scenario.url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(
      `Failed downloading ${scenario.title} with HTTP ${String(response.status)}`,
    );
  }

  const tempPath = `${targetPath}.tmp`;
  await pipeline(
    Readable.fromWeb(response.body),
    fs.createWriteStream(tempPath),
  );
  fs.renameSync(tempPath, targetPath);

  const sizeMb = (fs.statSync(targetPath).size / (1024 * 1024)).toFixed(1);
  console.log(`Saved ${targetPath} (${sizeMb} MB).`);
}
