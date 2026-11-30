import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = mkdtempSync(join(tmpdir(), 'oxog-package-'))
const root = fileURLToPath(new URL('../', import.meta.url))
const npm = process.env.npm_execpath
const run = (args, cwd, env = process.env) => execFileSync(process.execPath, args, { cwd, env, stdio: 'inherit' })

try {
  const [{ filename }] = JSON.parse(execFileSync(process.execPath, [
    npm, 'pack', '--ignore-scripts', '--json', '--pack-destination', project,
  ], { cwd: root, encoding: 'utf8' }))
  writeFileSync(join(project, 'package.json'), '{"private":true}')
  // npm can export the user's allow-scripts setting as an invalid project install flag.
  const installEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    name.toLowerCase() !== 'npm_config_allow_scripts'
  ))
  run([npm, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund',
    '--no-package-lock', join(project, filename)], project, installEnv)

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
