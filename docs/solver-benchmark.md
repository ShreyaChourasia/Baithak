# Plan benchmark, 19 December 2026

The isolated `baithak-perf` stack used 3008 MB x86 Lambda functions in ap-south-1. Tests used the API and workflow image built at e137c39, swapping only the solver in the step image. The branch itself includes main through e0c88ba. The harness submits confirmed rules directly. It measures from POST to the first completed poll, including 500 ms polling intervals. It excludes Amplify, speech, rule parsing and rendering.

## Follow-up review of b1fb562

The AWS figures below were measured on b1fb562 before the review fixes. The follow-up used the reviewer's `stress` and `fallback` scripts on Windows and the Linux Lambda image locally. No new Lambda timing was measured.

| Ten hard rules | Windows solve | Windows objective | Linux objective |
| --- | ---: | ---: | ---: |
| Main e0c88ba | 7.58 s | 70,450 | 65,829 |
| b1fb562 | 9.69 s | 64,812 | unmeasured |
| Revised solver | 7.52 s | 70,450 | 65,829 |

These are individual runs on the same synthetic data. Timing differences below a tenth of a second are noise. The ten-rule case is still slower than the demo, and the Linux and Windows builds still differ.

The original objective now gets a single focused search with its full deterministic budget. CP-SAT can stop this search within 4.5% of its upper bound. The shorter quiet-zone proposal is accepted only when its original score is within 5% of the bonus-inclusive upper bound, down from 10%. The bonus is nonnegative, so this also bounds the gap for the original objective. The percentage is measured against the absolute incumbent score, floored at one. A budget-limited result can have a wider gap. Small solves and re-plans retain the 0.2% early-stop target.

Quiet is one component of plan quality. On Windows without rules the revised plan scored 50 for quiet and 71,548 on the original objective. Main scored 39 and 71,867 respectively. The quiet bonus helps explore a different plan and is excluded from that comparison.

Forcing every optimization attempt to return UNKNOWN moved 358 of 388 existing guests on b1fb562. The revised fallback moved four, with all three rules satisfied. The fallback checks zero moves first, then increases the limit only after proven infeasibility, up to the smaller of the new guest count and one table's capacity. Guests whose old table disappeared count as moves. A failed restricted attempt returns a timeout instead of claiming the original rules conflict. Basic plans carry a solver flag and a warning via the existing API message field.

## Play demo with 16 college friends

| Solver | First click after image update | Warm click | Warm solve step | Warmth / fairness / quiet / groups / side mix / VIP |
| --- | ---: | ---: | ---: | --- |
| Previous 0.2, e137c39 | 17.2 s | 14.7 s | 13.6 s | 81 / 71 / 72 / 97 / 42 / 70 |
| Main 1.0, 0ac3002 | 20.6 s | 18.3 s | 16.8 s | 97 / 100 / 39 / 100 / 58 / 89 |
| Revised 0.2 | 7.6 s | 5.3–5.4 s | 4.1–4.2 s | 99 / 100 / 50 / 97 / 55 / 100 |

Both prior versions returned plans on these two AWS attempts each. The old fast search exhausted its initial budget in local replay and its backup produced a weak plan. The revised model checks each non-neighbouring table pair once for a group that cannot fit at one table. All three hard rules held. The groups score fell three points versus the 1.0 run. At unchanged memory, the warm solve step used about 76% fewer GB-seconds.

## Repeatability and limits

| Scenario | Warm sequential | Five concurrent | Kapoor re-plan |
| --- | ---: | ---: | ---: |
| Empty rule list | 5.2 s | 5.2–5.3 s | 2.0 s |
| Three seed rules, 9 friends | 4.7–4.8 s | 4.7–5.3 s | 2.0 s |
| Play demo, 16 friends | 5.3–5.4 s | 5.3–7.0 s | 2.0 s |

Within each scenario, three sequential and five concurrent first plans returned identical guest-to-table assignments. Windows matched Lambda on all three first plans and all three re-plans. All re-plans added five guests, moved four and broke zero rules. The empty-rule first plan scored 50 for quiet and 50 for side mix. Its warm click previously took 4.7–4.8 s.

Other weddings can run longer and differ across platforms. Removing a household or submitting just one or two seed rules produced differences between the Windows and Linux OR-Tools builds. Sorting by guest ID stabilized reversed input order. The last-resort feasibility pass keeps hard rules and can sacrifice preference scores. A timeout can still occur if no solution is found by the safety deadline.

## Reproduce

Use an isolated API with synthetic data. These commands create events and plans. No production template changes are required.

```powershell
.venv/Scripts/python -m scripts.bench.aws_stress $ApiUrl
.venv/Scripts/python -m scripts.bench.aws_stress $ApiUrl --seed-rules
.venv/Scripts/python -m scripts.bench.aws_stress $ApiUrl --play-demo
```
