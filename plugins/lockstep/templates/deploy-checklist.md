# Deploy checklist: <issue ref>

## Checklist
- [ ] Only reviewed, committed code; working tree clean and equal to what was reviewed.
- [ ] Review result and verification report attached.
- [ ] Rollback plan in one line: exact command, what it undoes, how long.
- [ ] Data changes go expand → migrate → contract across separate releases; backfills are idempotent with a dry run. Agents never run migrations against shared or production stores.
- [ ] Staging or preview first, with its URL or output shown.
- [ ] Post-deploy check defined: smoke test against the real target, logs, one key metric.

## Approval sequence
Steps marked ✋ are proposed one at a time and need the owner's explicit yes. Approval for one step never covers the next.

1. ✋ Commit
2. ✋ Push + open MR/PR
3. ✋ Merge (after the pipeline passes, when required)

Only when a deploy target is configured or the owner asked to ship:

4. ✋ Staging / preview
5. ✋ Production deploy
6. Post-deploy check (read-only: smoke test, logs, key metric; no approval needed)
7. ✋ If broken: roll back or switch the flag off first, then diagnose

Always last:

8. ✋ Close issue / delete branch
