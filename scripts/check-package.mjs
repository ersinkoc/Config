import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = mkdtempSync(join(tmpdir(), 'oxog-package-'))
const root = fileURLToPath(new URL('../', import.meta.url))
const npm = process.env.npm_execpath
const run = (args, cwd, env = process.env) => execFileSync(process.execPath, args, { cwd, env, stdio: 'inherit' })

try {
  // npm 10 can invoke prepare during pack. Skip Git hook setup for this fixture.
  execFileSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--pack-destination', project], {
    cwd: root,
    env: { ...process.env, HUSKY: '0' },
  })
  const archives = readdirSync(project).filter(name => name.endsWith('.tgz'))
  if (archives.length !== 1) throw new Error('Expected a single npm package archive')
  writeFileSync(join(project, 'package.json'), '{"private":true}')
  // npm can export the user's allow-scripts setting as an invalid project install flag.
  const installEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    name.toLowerCase() !== 'npm_config_allow_scripts' && name.toLowerCase() !== 'npm_config_dry_run'
  ))
  run([npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
    '--no-package-lock', join(project, archives[0])], project, installEnv)

  for (const fixture of ['package-import.mts', 'package-require.cts', 'typescript-source.test.mjs', 'legacy-runtime.test.mjs']) {
    copyFileSync(join(root, 'tests', fixture), join(project, fixture))
  }
  run([join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--module',
    'NodeNext', '--verbatimModuleSyntax', '--typeRoots', join(root, 'node_modules/@types'),
    '--types', 'node', 'package-import.mts', 'package-require.cts'], project)
  run(['--test', 'typescript-source.test.mjs', 'legacy-runtime.test.mjs'], project)
  if (process.env.CONFIG_COMPAT_NODE) {
    execFileSync(process.env.CONFIG_COMPAT_NODE, ['--test', 'legacy-runtime.test.mjs'], {
      cwd: project,
      stdio: 'inherit',
    })
  }
} finally {
  rmSync(project, { recursive: true, force: true })
}
