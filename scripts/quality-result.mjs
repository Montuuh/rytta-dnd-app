// Says whether GitHub already passed every check, browser tests included, on the exact code of a commit.
// Used by the Quality workflow on main, so a merge does not repeat them, and before a release.
//   node scripts/quality-result.mjs [commit]     exit 0 when it passed, 1 when it has to be tested
import { execFileSync } from 'node:child_process'
import { passedRound, testedCommit } from './lib/quality-result.mts'

const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
const tree = (sha) => run('git', 'show', '-s', '--format=%T', sha)

const [sha, , merged] = run('git', 'show', '-s', '--format=%H %P', process.argv[2] ?? 'HEAD').split(
  ' ',
)
const tested = testedCommit(sha, {
  tree: tree(sha),
  merged: merged ? { sha: merged, tree: tree(merged) } : null,
})
const round = passedRound(
  JSON.parse(
    run(
      'gh',
      ...['run', 'list', '--workflow', 'ci.yml', '--event', 'pull_request', '--commit', tested],
      ...['--json', 'conclusion,createdAt,url'],
    ),
  ),
)
console.log(
  round
    ? `${sha.slice(0, 8)} is the code that passed in ${round.url}`
    : `${sha.slice(0, 8)} has no pull request round that passed: test it.`,
)
process.exitCode = round ? 0 : 1
