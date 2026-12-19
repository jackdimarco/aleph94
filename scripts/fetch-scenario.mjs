import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const SCENARIO_URL =
  'https://github.com/Aleph-One-Marathon/alephone/releases/download/release-20260930/Marathon-20260930-Data.zip';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDir = path.join(rootDir, 'web', 'public', 'scenarios');
const targetPath = path.join(targetDir, 'Marathon-Data.zip');

if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
  console.log(`Scenario archive already present: ${targetPath}`);
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });
console.log(`Downloading Classic Marathon scenario archive from ${SCENARIO_URL}...`);

const response = await fetch(SCENARIO_URL, { redirect: 'follow' });
if (!response.ok || !response.body) {
  throw new Error(`Download failed with HTTP ${String(response.status)}`);
}

const tempPath = `${targetPath}.tmp`;
await pipeline(
  Readable.fromWeb(response.body),
  fs.createWriteStream(tempPath),
);
fs.renameSync(tempPath, targetPath);

const sizeMb = (fs.statSync(targetPath).size / (1024 * 1024)).toFixed(1);
console.log(`Saved ${targetPath} (${sizeMb} MB).`);
