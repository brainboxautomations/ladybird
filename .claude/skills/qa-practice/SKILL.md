---
name: qa-practice
description: Measure how good Ladybird is. Tests a small practice shop with 20 bugs planted on purpose, then shows how many were found, missed and wrongly reported. Use after changing Ladybird's checkers, or when someone asks how accurate it is.
argument-hint: "[--quick]"
---

# /qa-practice

Arguments: `$ARGUMENTS`

The score only means something if nobody looks at the answers. Until step 5,
never open `practice/` (a hook blocks it), and don't tell the checkers that bugs
were planted or how many: they get the same instructions as for any project.

1. Say: "I'll test a practice shop with bugs planted on purpose and see how many
   I find. It takes as long as a full audit." (`--quick` = smoke test.)
2. `node scripts/practice.js start`. If it says the shop is still running, stop it first.
3. Run the normal audit from `.claude/skills/qa/SKILL.md` sections 4 to 6, without
   asking questions: project `practice-shop`, local, full depth, website + code.
   Include the double-check (5b).
4. `node scripts/stop.js practice-shop`.
5. `node scripts/practice.js score <run folder>`. Word matching isn't perfect, so
   read each ❌ next to the unmatched issues. If one clearly describes a missed
   bug, score again with `--map F012=coupon`. Never map a vague one.
6. Tell the QA: found X of 20, which were missed, and which reports matched
   nothing planted. Read those and say for each whether it's a real problem or a
   false alarm. Compare with `node scripts/practice.js history`.
   Say that one run is a rough guide: results vary from run to run.
