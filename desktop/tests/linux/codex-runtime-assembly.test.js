const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let runtime;

beforeAll(async () => {
  runtime = await import(path.resolve(__dirname, '..', '..', 'scripts', 'assemble-codex-runtime.mjs'));
});

describe('codex runtime assembly guards', () => {
  test('reuses the default generated runtime root but still rejects other existing outputs', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-runtime-output-'));
    const reusableRoot = path.join(tempRoot, 'codex-runtime');
    const explicitRoot = path.join(tempRoot, 'custom-runtime');
    fs.mkdirSync(reusableRoot, { recursive: true });
    fs.writeFileSync(path.join(reusableRoot, 'stale.txt'), 'stale\n', 'utf8');
    fs.mkdirSync(explicitRoot, { recursive: true });

    runtime.prepareAssemblyOutputRoot(reusableRoot, {
      defaultOutputRoot: reusableRoot,
    });

    let explicitError = null;
    try {
      runtime.prepareAssemblyOutputRoot(explicitRoot, {
        defaultOutputRoot: reusableRoot,
      });
    } catch (error) {
      explicitError = String(error?.message ?? error);
    }

    expect({
      reusableRootExists: fs.existsSync(reusableRoot),
      explicitError,
    }).toEqual({
      reusableRootExists: false,
      explicitError: `Refusing to overwrite existing assembled runtime root: ${explicitRoot}\nUse a different --output path.`,
    });
  });

  test('throws when a patch target is missing and the replacement is not already present', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-runtime-patch-'));
    const filePath = path.join(tempRoot, 'bundle.js');
    fs.writeFileSync(filePath, 'const version = 1;\n', 'utf8');

    expect(() =>
      runtime.applyPatchesToFile(filePath, [
        {
          label: 'missing patch target',
          target: 'const version = 2;',
          replacement: 'const version = 3;',
        },
      ]),
    ).toThrow('patch target not found');
  });

  test('allows already-applied replacements without failing the assembly step', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-runtime-patch-'));
    const filePath = path.join(tempRoot, 'bundle.js');
    fs.writeFileSync(filePath, 'const version = 3;\n', 'utf8');

    const patchResult = runtime.applyPatchesToFile(filePath, [
      {
        label: 'already patched bundle',
        target: 'const version = 2;',
        replacement: 'const version = 3;',
      },
    ]);

    expect(patchResult).toEqual([
      {
        label: 'already patched bundle',
        patched: false,
        skipped: true,
        reason: 'already patched bundle replacement already present',
      },
    ]);
  });

  test('hydrates lfs pointer files before copying required runtime helpers', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-runtime-lfs-'));
    const filePath = path.join(tempRoot, 'codex');
    fs.writeFileSync(
      filePath,
      ['version https://git-lfs.github.com/spec/v1', 'oid sha256:1234', 'size 99', ''].join('\n'),
      'utf8',
    );

    runtime.ensureHydratedFile(filePath, 'Test codex helper', {
      hydrate(targetPath) {
        fs.writeFileSync(targetPath, '#!/bin/sh\necho codex\n', 'utf8');
      },
    });

    expect(runtime.isGitLfsPointerFile(filePath)).toBe(false);
    expect(fs.readFileSync(filePath, 'utf8')).toContain('echo codex');
  });

  test('fails when an lfs pointer remains unresolved after hydration attempts', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-runtime-lfs-'));
    const filePath = path.join(tempRoot, 'codex');
    fs.writeFileSync(
      filePath,
      ['version https://git-lfs.github.com/spec/v1', 'oid sha256:1234', 'size 99', ''].join('\n'),
      'utf8',
    );

    expect(() =>
      runtime.ensureHydratedFile(filePath, 'Test codex helper', {
        hydrate() {},
      }),
    ).toThrow('still a Git LFS pointer');
  });
});
