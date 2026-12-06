// Stop hook: before Claude finishes a turn, run the checks for the parts of
// the repo that have uncommitted changes. Exit 2 keeps Claude working until
// they pass. On the retry (stop_hook_active) it only reports, to avoid loops.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const project = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()

const sh = (cmd, cwd) => spawnSync(cmd, { cwd, encoding: 'utf8', shell: true })
const changed = (dir) => sh(`git status --porcelain -- "${dir}"`, project).stdout.trim() !== ''

const failures = []

if (changed('backend')) {
  const py = path.join(project, 'backend', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  if (existsSync(py)) {
    const r = sh(`"${py}" -m pytest -q -x`, path.join(project, 'backend'))
    if (r.status !== 0) failures.push(`backend pytest failed:\n${(r.stdout + r.stderr).split('\n').slice(-40).join('\n')}`)
  }
}

if (changed('frontend') && existsSync(path.join(project, 'frontend', 'node_modules'))) {
  const r = sh('npm run --silent check:i18n', path.join(project, 'frontend'))
  if (r.status !== 0) failures.push(`frontend i18n check failed:\n${r.stdout}${r.stderr}`)
}

if (failures.length === 0) process.exit(0)

const report = failures.join('\n\n')
if (input.stop_hook_active) {
  // Already retried once this turn: tell the user instead of blocking again.
  console.log(JSON.stringify({ systemMessage: `Checks still failing:\n${report}` }))
  process.exit(0)
}
process.stderr.write(`${report}\n\nFix these before finishing.`)
process.exit(2)
