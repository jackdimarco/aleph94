import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webDir = path.join(rootDir, 'web');

function resolveNpmInvocation(npmArgs) {
  const npmExecPath = process.env.npm_execpath;
  if (npmExecPath && fs.existsSync(npmExecPath)) {
    return { command: process.execPath, args: [npmExecPath, ...npmArgs] };
  }

  const bundledNpmCli = path.join(
    path.dirname(process.execPath),
    'node_modules',
    'npm',
    'bin',
    'npm-cli.js',
  );
  if (fs.existsSync(bundledNpmCli)) {
    return { command: process.execPath, args: [bundledNpmCli, ...npmArgs] };
  }

  return { command: 'npm', args: npmArgs };
}

const checks = [
  { name: 'typecheck', args: ['run', 'typecheck'] },
  { name: 'lint', args: ['run', 'lint'] },
  { name: 'test', args: ['run', 'test'] },
  { name: 'build', args: ['run', 'build'] },
];

for (const check of checks) {
  console.log(`\n==> Running ${check.name}`);
  const invocation = resolveNpmInvocation(check.args);
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: webDir,
    stdio: 'inherit',
  });

  if (result.status !== 0) {
    console.error(`\nVerification failed at step: ${check.name}`);
    process.exit(result.status ?? 1);
  }
}

console.log('\nAll verification checks passed.');
