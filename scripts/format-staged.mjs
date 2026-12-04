// Pre-commit: format staged files with Prettier, as the CI format check does.
// Fully staged files are rewritten and staged again. A file with unstaged edits is only
// checked, so the commit never picks up hunks that were left out of it.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'

const bin = createRequire(import.meta.url).resolve('prettier/bin/prettier.cjs')

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const list = (output) => output.split('\0').filter(Boolean)
const differs = (...args) => {
  try {
    execFileSync('git', ['diff', '--quiet', ...args])
    return false
  } catch {
    return true
  }
}

// Post-commit: `git commit -- <paths>` commits the formatted files but leaves the real
// index holding their unformatted copies. Where the working copy matches the commit,
// that index entry is stale; point it back at the commit.
if (process.argv.includes('--after-commit')) {
  const committed = list(git('diff-tree', '--no-commit-id', '--name-only', '-r', '-z', 'HEAD'))
  for (const file of committed) {
    if (!differs('HEAD', '--', file) && differs('--cached', 'HEAD', '--', file)) {
      git('reset', '-q', 'HEAD', '--', file)
    }
  }
  process.exit(0)
}

const staged = list(git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'))
if (staged.length === 0) process.exit(0)

const unstaged = new Set(list(git('diff', '--name-only', '-z')))
const whole = staged.filter((file) => !unstaged.has(file))
const partial = staged.filter((file) => unstaged.has(file))

const prettier = (mode, files) => {
  const flags = [
    mode,
    '--ignore-unknown',
    '--end-of-line',
    'auto',
    '--ignore-path',
    '.gitignore',
    '--ignore-path',
    '.prettierignore',
    '--ignore-path',
    '.git/info/exclude',
  ]
  for (let start = 0; start < files.length; start += 50) {
    execFileSync(process.execPath, [bin, ...flags, ...files.slice(start, start + 50)], {
      stdio: 'inherit',
    })
  }
}

if (whole.length > 0) {
  prettier('--write', whole)
  for (let start = 0; start < whole.length; start += 50) {
    git('add', '--', ...whole.slice(start, start + 50))
  }
}

if (partial.length > 0) {
  try {
    prettier('--check', partial)
  } catch {
    console.error(
      'Partly staged files need formatting. Run npx prettier --write on them and stage again.',
    )
    process.exit(1)
  }
}
