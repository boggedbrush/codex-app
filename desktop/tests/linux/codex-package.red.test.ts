import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@jest/globals';

import { desktopRoot, readDesktopFile } from './recovered-bundle.helpers';

type PackageJson = {
  scripts?: Record<string, string>;
};

function getScriptFilePathsFromCommand(command: string): string[] {
  const scriptPaths = new Set<string>();
  const regex = /node\s+\.\/scripts\/([^\s"']+)/g;
  let match: RegExpExecArray | null = regex.exec(command);

  while (match?.[1]) {
    scriptPaths.add(`scripts/${match[1]}`);
    match = regex.exec(command);
  }

  return Array.from(scriptPaths);
}

describe('Codex package staging RED contract', () => {
  test('desktop package scripts expose canonical codex-package staging commands', () => {
    const packageJson = JSON.parse(readDesktopFile('package.json')) as PackageJson;
    const scripts = packageJson.scripts ?? {};
    const requiredScripts = [
      'assemble:codex-runtime',
      'build:codex:linux',
      'stage:codex-package',
      'make:linux:arm64:deb',
      'package:linux:x64:ci',
      'package:linux:arm64:ci',
      'make:linux:x64:ci',
      'make:linux:x64:deb:ci',
      'make:linux:x64:rpm:ci',
      'make:linux:x64:appimage:ci',
      'make:linux:arm64:deb:ci',
    ];
    const scriptPaths = new Set<string>();

    for (const scriptName of requiredScripts) {
      expect(scripts[scriptName]).toBeDefined();
      const command = scripts[scriptName] as string;
      for (const relativeScriptPath of getScriptFilePathsFromCommand(command)) {
        scriptPaths.add(relativeScriptPath);
      }
    }

    const obsoleteScriptEntries = Object.entries(scripts).filter(
      ([name, command]) => /legacy/i.test(name) || /3-12/.test(name) || /legacy/i.test(command) || /3-12/.test(command),
    );
    expect(obsoleteScriptEntries).toHaveLength(0);

    expect(scriptPaths.size).toBeGreaterThan(0);

    for (const relativeScriptPath of scriptPaths) {
      expect(fs.existsSync(path.join(desktopRoot, relativeScriptPath))).toBe(true);
    }
  });

  test('codex staging scripts target the codex payload and avoid recovered-runtime coupling', () => {
    const packageJson = JSON.parse(readDesktopFile('package.json')) as PackageJson;
    const scripts = packageJson.scripts ?? {};
    const codexScriptCommands = [
      scripts['assemble:codex-runtime'],
      scripts['build:codex:linux'],
      scripts['stage:codex-package'],
    ].filter((command): command is string => typeof command === 'string');
    const scriptRelativePaths = new Set<string>();

    for (const command of codexScriptCommands) {
      for (const scriptPath of getScriptFilePathsFromCommand(command)) {
        scriptRelativePaths.add(scriptPath);
      }
    }

    expect(scriptRelativePaths.size).toBeGreaterThan(0);
    const joinedScriptSources = Array.from(scriptRelativePaths)
      .map((relativePath) => readDesktopFile(relativePath))
      .join('\n');
    expect(joinedScriptSources).toContain("path.join(repoRoot, 'codex', 'app', 'resources')");
    expect(joinedScriptSources).toContain("app.asar");
    expect(joinedScriptSources).toContain("resources");
    expect(joinedScriptSources).not.toContain("recovered/app-asar-extracted");

    for (const relativePath of scriptRelativePaths) {
      const source = readDesktopFile(relativePath);

      expect(source).not.toMatch(/codex-\d-\d+/);
      expect(source).not.toContain("app.asar.bak.");
      expect(source).not.toContain("rm -rf");
    }

    const assembleSource = readDesktopFile('scripts/assemble-codex-runtime.mjs');
    expect(assembleSource).toContain('function applyStringPatch(');
    expect(assembleSource).toContain('patch target not found');
  });

  test('codex staging scripts intentionally handle shell payload files that drift from current Linux shell', () => {
    const packageJson = JSON.parse(readDesktopFile('package.json')) as PackageJson;
    const scripts = packageJson.scripts ?? {};
    const codexScriptCommands = [
      scripts['assemble:codex-runtime'],
      scripts['build:codex:linux'],
      scripts['stage:codex-package'],
    ].filter((command): command is string => typeof command === 'string');
    const scriptRelativePaths = new Set<string>();

    for (const command of codexScriptCommands) {
      for (const scriptPath of getScriptFilePathsFromCommand(command)) {
        scriptRelativePaths.add(scriptPath);
      }
    }

    expect(scriptRelativePaths.size).toBeGreaterThan(0);

    const joinedScriptSources = Array.from(scriptRelativePaths)
      .map((relativePath) => readDesktopFile(relativePath))
      .join('\n');

    expect(joinedScriptSources).toContain('resources.pak');
    expect(joinedScriptSources).toContain('chrome_100_percent.pak');
    expect(joinedScriptSources).toContain('v8_context_snapshot.bin');
    expect(joinedScriptSources).toContain('icudtl.dat');
  });

  test('codex linux build rejects stale assembled runtime caches', () => {
    const buildSource = readDesktopFile('scripts/build-codex-linux-runtime.mjs');

    expect(buildSource).toContain("import asar from '@electron/asar';");
    expect(buildSource).toContain('function assertCurrentAssembledRuntime({ assembledRoot })');
    expect(buildSource).toContain("asar.extractFile(asarPath, 'package.json')");
    expect(buildSource).toContain('Existing assembled runtime root is stale');
    expect(buildSource).toContain('assertCurrentAssembledRuntime({ assembledRoot });');
  });

  test('codex staging scripts preserve Linux native modules via app.asar.unpacked from the shell', () => {
    const packageJson = JSON.parse(readDesktopFile('package.json')) as PackageJson;
    const scripts = packageJson.scripts ?? {};
    const codexScriptCommands = [
      scripts['assemble:codex-runtime'],
      scripts['build:codex:linux'],
      scripts['stage:codex-package'],
    ].filter((command): command is string => typeof command === 'string');
    const scriptRelativePaths = new Set<string>();

    for (const command of codexScriptCommands) {
      for (const scriptPath of getScriptFilePathsFromCommand(command)) {
        scriptRelativePaths.add(scriptPath);
      }
    }

    expect(scriptRelativePaths.size).toBeGreaterThan(0);

    const joinedScriptSources = Array.from(scriptRelativePaths)
      .map((relativePath) => readDesktopFile(relativePath))
      .join('\n');

    expect(joinedScriptSources).toContain('app.asar.unpacked');
    expect(joinedScriptSources).toContain('Linux shell app.asar.unpacked');
  });

  test('codex payload prerequisites are present in repo for deterministic staging', () => {
    expect(fs.existsSync(path.join(desktopRoot, '..', 'codex', 'app', 'resources', 'app.asar'))).toBe(true);
    expect(fs.existsSync(path.join(desktopRoot, '..', 'codex', 'app', 'resources', 'codex'))).toBe(true);
    expect(fs.existsSync(path.join(desktopRoot, '..', 'codex', 'app', 'resources', 'rg'))).toBe(true);
  });

  test('linux release workflow hydrates helpers and writes concrete release note filenames', () => {
    const workflowSource = readDesktopFile('../.github/workflows/linux-release.yml');
    const setupActionSource = readDesktopFile('../.github/actions/setup-desktop/action.yml');
    const hydrateActionSource = readDesktopFile('../.github/actions/hydrate-linux-helpers/action.yml');

    expect(workflowSource).not.toContain('lfs: true');
    expect(workflowSource).toContain('build-linux-x64:');
    expect(workflowSource).not.toContain('validate-linux:');
    expect(workflowSource).not.toContain('package-linux-x64:');
    expect(workflowSource).not.toContain('make-linux-x64:');
    expect(workflowSource).toContain('package-linux-arm64-deb:');
    expect(workflowSource).toContain('publish-release:');
    expect(workflowSource).toContain('uses: ./.github/actions/setup-desktop');
    expect(workflowSource).toContain('uses: ./.github/actions/hydrate-linux-helpers');
    expect(workflowSource).toContain('npm run test:linux:ci');
    expect(workflowSource).toContain('npm run package:linux:x64:ci');
    expect(workflowSource).toContain('npm run make:linux:x64:deb:ci');
    expect(workflowSource).toContain('npm run make:linux:x64:rpm:ci');
    expect(workflowSource).toContain('npm run make:linux:x64:appimage:ci');
    expect(workflowSource).toContain('make linux x64 deb completed');
    expect(workflowSource).toContain('make linux x64 rpm completed');
    expect(workflowSource).toContain('make linux x64 AppImage completed');
    expect(workflowSource).toContain('npm run package:linux:arm64:ci');
    expect(workflowSource).toContain('npm run make:linux:arm64:deb:ci');
    expect(workflowSource).not.toContain('codex-internal-linux-x64-package');
    expect(workflowSource).not.toContain('codex-linux-x64-package.tgz');
    expect(workflowSource).toContain('pattern: codex-app-linux-*');
    expect(workflowSource).toContain('merge-multiple: true');
    expect(workflowSource).toContain('Hydrate Linux codex helpers');
    expect(setupActionSource).toContain('npm ci --prefer-offline --no-audit --fund=false');
    expect(setupActionSource).toContain('~/.cache/electron');
    expect(setupActionSource).toContain('~/.node-gyp');
    expect(hydrateActionSource).toContain('Cache Codex helper package');
    expect(hydrateActionSource).toContain(
      'CODEX_CLI_VERSION="$(node -p "require(\'./desktop/package.json\').codexCliVersion")"',
    );
    expect(hydrateActionSource).toContain('"@openai/codex@${CODEX_CLI_VERSION}"');
    expect(hydrateActionSource).not.toMatch(/@openai\/codex@0\.\d+\.\d+/);
    expect(workflowSource).toContain('Verify Linux codex helpers');
    expect(hydrateActionSource).toContain("*/vendor/*/bin/codex");
    expect(workflowSource).toContain('runs-on: ubuntu-22.04-arm');
    expect(workflowSource).toContain('package-linux-arm64-deb');
    expect(workflowSource).toContain('Hydrate Linux arm64 codex helpers');
    expect(hydrateActionSource).toContain(
      '--os=linux --cpu="${TARGET_CPU}" "@openai/codex@${CODEX_CLI_VERSION}"',
    );
    expect(workflowSource).toContain('desktop/resources/bin/linux-arm64/codex');
    expect(workflowSource).toContain('desktop/resources/bin/linux-arm64/rg');
    expect(workflowSource).toContain('desktop/resources/bin/linux-arm64/git');
    expect(workflowSource).not.toContain('Test Linux arm64 contracts');
    expect(workflowSource).toContain('Rebuild Linux arm64 native modules');
    expect(workflowSource).toContain('Package Linux arm64 app');
    expect(workflowSource).toContain('Make Linux arm64 deb');
    expect(workflowSource).toContain('CURRENT_APPIMAGE_NAME=');
    expect(workflowSource).toContain('RELEASE_SUFFIX="v${RELEASE_SUFFIX}"');
    expect(workflowSource).toContain('SAFE_REF_NAME="${GITHUB_REF_NAME//[^A-Za-z0-9._-]/-}"');
    expect(workflowSource).toContain('RELEASE_SUFFIX="${SAFE_REF_NAME}-${GITHUB_RUN_NUMBER}-${GITHUB_SHA::7}"');
    expect(workflowSource).toContain('codex-app-linux-x64-${RELEASE_SUFFIX}.AppImage');
    expect(workflowSource).toContain('CURRENT_DEB_NAME=');
    expect(workflowSource).toContain('codex-app-linux-x64-${RELEASE_SUFFIX}.deb');
    expect(workflowSource).toContain('CURRENT_RPM_NAME=');
    expect(workflowSource).toContain('codex-app-linux-x64-${RELEASE_SUFFIX}.rpm');
    expect(workflowSource).toContain('codex-app-linux-arm64-${RELEASE_SUFFIX}.deb');
    expect(workflowSource).toContain('RELEASE_NOTES_LINUX.txt');
    expect(workflowSource).toContain('- ${CURRENT_APPIMAGE_NAME}');
    expect(workflowSource).toContain('- ${CURRENT_DEB_NAME}');
    expect(workflowSource).toContain('- ${CURRENT_RPM_NAME}');
  });

  test('aur package repackages the canonical GitHub deb release without committed binaries', () => {
    const pkgbuildSource = readDesktopFile('../packaging/aur/openai-codex-desktop-bin/PKGBUILD');
    const srcInfoSource = readDesktopFile('../packaging/aur/openai-codex-desktop-bin/.SRCINFO');

    expect(pkgbuildSource).toContain('pkgname=openai-codex-desktop-bin');
    expect(pkgbuildSource).toContain('codex-app-linux-x64-v${pkgver}.deb');
    expect(pkgbuildSource).toContain('/releases/download/v${pkgver}/codex-app-linux-x64-v${pkgver}.deb');
    expect(pkgbuildSource).toContain('sha256sums=');
    expect(pkgbuildSource).toContain('bsdtar --no-same-owner -xf "${data_tar}"');
    expect(pkgbuildSource).toContain("provides=('codex-desktop')");
    expect(pkgbuildSource).toContain("conflicts=('codex-desktop')");

    expect(srcInfoSource).toContain('pkgbase = openai-codex-desktop-bin');
    expect(srcInfoSource).toContain('source = codex-app-linux-x64-v26.601.21319.deb::https://github.com/am-will/codex-app/releases/download/v26.601.21319/codex-app-linux-x64-v26.601.21319.deb');
    expect(srcInfoSource).toContain('sha256sums = e40e2395b397c48f804715e5bbe8a91e8c9f2ba8c8189b595beedbe6b0904646');

    const aurDir = path.join(desktopRoot, '..', 'packaging', 'aur', 'openai-codex-desktop-bin');
    const aurFiles = fs.readdirSync(aurDir);
    expect(aurFiles).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/\.(deb|rpm|AppImage|pkg\.tar\.zst)$/),
    ]));
  });
});
