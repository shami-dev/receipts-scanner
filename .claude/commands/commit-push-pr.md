Ship the current branch as a PR, following this repo's workflow:

1. Ensure everything is committed: `git status`. If anything is uncommitted, stage and commit
   it with a Conventional Commit subject.
2. Run `npm run lint && npm run typecheck && npm test --if-present && npm run build`. Fix
   anything that fails before continuing.
3. Push the branch: `git push -u origin HEAD`.
4. Open a PR with `gh pr create` — title is a Conventional Commit subject (it becomes the
   squash commit message), body is What / Why / Verification.
5. `gh pr checks --watch` and wait for CI and the Vercel preview to go green.
6. If checks fail, or the diff grew beyond the intended scope, or something needs a secret
   or a dashboard action — stop and ask instead of merging.
7. Once green: `gh pr merge --squash --delete-branch`, then `git switch main && git pull`.
8. Update memory: record anything from this chat worth persisting (decisions, roadmap state,
   feedback), then stop.
