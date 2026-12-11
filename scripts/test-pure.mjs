import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outDir = mkdtempSync(join(tmpdir(), 'syncworship-tests-'));

try {
  execFileSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    [
      'tsc',
      '--noEmit',
      'false',
      '--outDir',
      outDir,
      '--module',
      'commonjs',
      '--moduleResolution',
      'node',
      '--target',
      'es2020',
      '--esModuleInterop',
      'src/lib/transpose.ts',
      'src/lib/sections.ts',
      'src/lib/chartToInline.ts',
    ],
    { stdio: 'inherit' },
  );

  execFileSync(process.execPath, ['--test', 'tests/pure.test.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, TEST_OUT_DIR: outDir },
  });
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
