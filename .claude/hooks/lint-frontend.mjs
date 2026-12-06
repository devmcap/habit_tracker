// PostToolUse hook (Write|Edit): lint the edited frontend file with oxlint.
// Exit 2 sends the lint errors back to Claude so it fixes them right away.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const file = input.tool_input?.file_path
if (!file || !/\.(ts|tsx)$/.test(file)) process.exit(0)

const project = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()
const frontend = path.resolve(project, 'frontend')
const target = path.resolve(file)
if (!target.toLowerCase().startsWith((frontend + path.sep).toLowerCase())) process.exit(0)

const bin = path.join(frontend, 'node_modules', '.bin', process.platform === 'win32' ? 'oxlint.cmd' : 'oxlint')
if (!existsSync(bin)) process.exit(0) // e.g. a worktree without npm install

const run = spawnSync(`"${bin}" "${target}"`, { cwd: frontend, encoding: 'utf8', shell: true })
const name = path.relative(project, target)
const findings = run.stdout.split('\n').filter((l) => /: (warning|error) /.test(l))

if (run.status !== 0) {
  // Lint errors: report back as feedback Claude must act on.
  process.stderr.write(`oxlint errors in ${name}:\n${run.stdout}${run.stderr}`)
  process.exit(2)
}
if (findings.length > 0) {
  // Warnings (some may predate this edit): pass them as context, without nagging.
  const additionalContext = `oxlint warnings in ${name} (fix the ones your edit introduced):\n${findings.join('\n')}`
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } }))
}
