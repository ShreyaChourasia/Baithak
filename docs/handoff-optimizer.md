# Handoff: make the seating solve fast on AWS (paste everything below the line into Claude Code)

---

You are an expert in combinatorial optimisation (OR-Tools CP-SAT) and AWS serverless performance. Your job: make **Plan seating** in **Baithak** fast on AWS Lambda while keeping plans identical run to run and at least as good as today. Deadline: **Sunday night** (hackathon; judges see only a 3-minute video, so a 20 s wait on screen is the problem). Read `CLAUDE.md`, `docs/architecture.md`, `docs/deploy.md` and `solver/solve.py` first, and follow `CLAUDE.md` rules (honest numbers in the UI, no secrets committed, comments ≤ 2 lines).

## Current AWS setup (ap-south-1, stack `baithak`, all in `template.yaml`)
- **Amplify Hosting** (React app) → **API Gateway HTTP API** → **API Lambda** (container image; FastAPI app `backend/dev_server.py` via Mangum in `backend/lambda_api.py`).
- `POST /api/events/{id}/plan` writes a run item to **DynamoDB** and starts the **Step Functions Standard** workflow `baithak-Plan` (`statemachine/plan.asl.json`): Validate → ReadRules → Solve → Explain → Save → (Catch → ReportFailure). Every state invokes **one step Lambda** (`backend/lambda_steps.py`, same image, `ImageConfig.Command`) with ids only.
- Event documents (400 guests + plan history) live in **S3** (`backend/storage.py`; too big for a DynamoDB item). Solve pickles its result to `s3://…/runs/<run_id>/result.pkl` for Explain and Save. DynamoDB holds the event index, guest-finder tokens and runs (`RUN#id`, step + per-step ms timings the UI polls via `GET /api/runs/{id}`).
- Step Lambda: **3008 MB** (new-account cap; ≈ 2 vCPU), x86_64, 60 s timeout. Image ≈ 1.14 GB (`Dockerfile`, `public.ecr.aws/lambda/python:3.12` + OR-Tools 9.15). EventBridge Scheduler pings both Lambdas every 5 min (`{"warm": true}`) to avoid ~15 s cold starts.
- Bedrock is not involved in Plan (only in typed-rule parsing on the API Lambda).

## The solver (`solver/solve.py:solve`)
- Units = households (~140 for 388 confirmed guests); 40 tables × 10 seats. Booleans `x[u,t]` (~5,600) with ExactlyOne per unit, capacity per table (wheelchair = 2 seats).
- Hard rules are assumption literals; the main solve runs on a **clone with all assumptions fixed to 1** (assumptions force one worker); `_explain_conflict` (single worker, 5 s cap per call) only runs when infeasible.
- Objective (Maximize) = per `(u,t)` linear coefficients (warmth × priority, cold-zone fairness penalty, noise, stage view, washroom walk, buffet calm) + `_tables_used_penalty` helper structures for friend groups (weight 120) and same-language clusters (weight 15) + per-table side-mix booleans + soft rules + **stability** bonus (and `AddHint`s) for re-plans.
- Parameters today: `random_seed=7`, `interleave_search=True`, `num_workers=8` (default arg `workers=8`), `max_deterministic_time = time_limit * DET_PER_SECOND` (time_limit = 10 from `backend/workflow.py:solve_step`), `max_time_in_seconds = max(3*time_limit, 30)` as a safety cap, `relative_gap_limit=0.002` (never reached; gap is ~4 %). Set iteration was made ordered so model build is deterministic across `PYTHONHASHSEED`.
- **Uncommitted but deployed:** `DET_PER_SECOND` changed 2.0 → 1.0 (same quality locally; see below). Decide whether to keep it and commit it with your work.

## Measurements so far
| Where | Budget | Solve wall | Notes |
|---|---|---|---|
| Laptop (12 CPUs) | 1.0 | 2.7 s | det 10.18, obj 71,479, bound ~74,600, FEASIBLE |
| Laptop | 2.0 | 5.2 s | obj 71,611 |
| Lambda image in Docker `--cpus=2` | 1.0 | 4.1 s | identical obj → deterministic |
| Lambda image in Docker `--cpus=1` | 1.0 | 7.8 s | |
| **AWS Lambda 3008 MB** | 2.0 | ~20 s | |
| **AWS Lambda 3008 MB** | 1.0 | **~22 s** | halving budget did not help on Lambda → something other than the budget dominates there |
| AWS stable re-plan (+5 guests) | 1.0 | 2.4 s click-to-done | 5 added, 0 moved, 0 rules broken |
| AWS 5 concurrent plans | 1.0 | 19–25 s each | all ok, **but seating differed from the sequential runs** (determinism bug) |

Quality today (seed wedding + `data/seed_rules.json`): rules 3/3, 12/12 elders and 6/6 babies by a heater, 3/3 wheelchairs on the ramp, scores ≈ warmth 99, fairness 100, quiet 50, groups 97, side_mix 50–52, vip_stage 100.

**Leading hypotheses** (verify, don't assume):
1. `os.cpu_count()` on Lambda reports the host's CPUs, not the ~2 vCPUs you get; 8 CP-SAT workers on ≤ 2 throttled vCPUs thrash. Lambda vCPUs are also slower per core than a desktop.
2. Concurrency mismatch: cold or contended containers hit the 30 s wall cap before the deterministic budget ends, so the search stops at a different point. The budget must always end first, or the cap must be removed or raised far above it (the Lambda timeout is 60 s).
3. Part of the 22 s may be outside `Solver.Solve` (model build in Python, clone, `_seat_order`, S3 pickle). Measure the split on Lambda; add temporary timing logs to CloudWatch.

## Targets
- Plan (click to done) on AWS: **≤ 8 s**; stretch **≤ 5 s**. Stable re-plan stays ≤ 3 s with few moves.
- **Same input → same seating**: sequential, concurrent, cold and warm, laptop vs Lambda if possible (at minimum, Lambda vs Lambda).
- Quality ≥ the numbers above; hard rules never broken; infeasibility explanation still works.
- `.venv/Scripts/python -m pytest -q` green (40 tests incl. 400-guest perf test and `test_same_input_same_plan`); `cd frontend && npm run build` green.
- Cost stays in free tier or cents; no idle servers left running.

## Ideas to try (not limited to these; go experimental if the safe ones fall short)
**Solver parameters for small CPUs**
- `num_workers` = real vCPUs (sweep 1, 2, 4 on Lambda). `num_workers=1` is deterministic without `interleave_search`. Detect vCPUs from `AWS_LAMBDA_FUNCTION_MEMORY_SIZE` (≈ 1 vCPU per 1,769 MB) or cgroup quota, not `os.cpu_count()`.
- Sweep `max_deterministic_time`, `linearization_level`, `symmetry_level`, `cp_model_presolve`, `num_search_workers` + `interleave_search_chunk_size`, `search_branching`, `use_lns_only`, `relative_gap_limit` with a smarter bound.
- Make the wall cap never bind: drop it or set it to ~50 s (below the Lambda timeout), so determinism comes only from the deterministic budget.

**Model**
- Symmetry breaking for identical tables (same scores and adjacency) and identical units.
- Cheaper `_tables_used_penalty` formulation (fewer helper booleans), or drop or merge the language term if it costs a lot for little gain; aggregate per-table side-mix more cheaply.
- Scale or round objective coefficients to shrink the objective's dynamic range (helps the LP bound and LNS).
- A greedy warm start (priority guests to warmest tables, families together) passed as `AddHint` to every first plan, not only re-plans.
- Decomposition: seat priority and wheelchair units first, then fix them and solve the rest; or a custom LNS over table neighbourhoods.

**AWS / Lambda**
- arm64 (Graviton) image: often faster per vCPU and 20 % cheaper; check the OR-Tools wheel exists for aarch64 (it does for manylinux) and benchmark.
- Request a Lambda memory quota increase to 10,240 MB (≈ 6 vCPU) via AWS Support, and design to use it when granted (memory as a parameter).
- **Parallel portfolio across Lambdas:** a Step Functions **Map** state runs N solver Lambdas with different deterministic seeds or strategies on the same input, then a reducer picks the best objective (tie-break on seed). Deterministic, ≈ one Lambda's wall time, N× compute, and a strong AWS-native story for the video.
- **Deterministic result cache:** same input hash (guests, venue, rules, weights, previous plan) → reuse the stored result from S3/DynamoDB. Valid because solves are deterministic; the UI must say honestly that it was reused (no fake "found in X s").
- **Speculative pre-solve:** when rules, RSVPs or weights change, start a background solve so Plan is instant if nothing changed since.
- **Stream improving solutions:** a `CpSolverSolutionCallback` writes the best-so-far objective/plan to DynamoDB so the UI can show progress (perceived speed). Keep the final result deterministic.
- Fargate (up to 16 vCPU) or a warm EC2 instance for the Solve state via `ecs:runTask.sync` or an HTTP call: only if Lambda can't reach the target; account for Fargate's 30–60 s start time and running cost.
- Trim the image (cold start), provisioned concurrency for the step Lambda during the demo window only.

## Tools already in the repo
- `scripts/bench/solve_profile.py [budget…]`: Solve wall vs deterministic time, objective, bound. Run inside the Lambda image with CPU limits: `MSYS_NO_PATHCONV=1 docker run --rm --cpus=2 -v "<abs path>/scripts/bench/solve_profile.py:/tmp/p.py" -w /var/task --entrypoint python planstepfunction:steps /tmp/p.py 1`.
- `scripts/bench/quality_vs_budget.py 0.5 1 2`: quality numbers plus a one-family re-plan per budget.
- `scripts/bench/aws_stress.py <ApiUrl>`: 3 sequential plans (identical?), stable re-plan, 5 concurrent plans (identical?), GET latency.

## How to deploy experiments (don't break the live demo)
- **Deploy experiments to a separate stack**, never `baithak`: `sam build && sam deploy --stack-name baithak-perf --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 --resolve-image-repos`. Use its `ApiUrl` output with the bench scripts. `sam delete --stack-name baithak-perf --region ap-south-1` when done (empty its bucket first).
- Windows: SAM is at `"/c/Program Files/Amazon/AWSSAMCLI/bin/sam.cmd"`; Docker Desktop must be running. A shell hook rewrites some commands, so put complex shell logic in Python scripts rather than long one-liners.
- AWS account is new: Lambda memory ≤ 3008 MB until a quota increase; Bedrock blocked until account verification (irrelevant to Plan).

## Git
- Branch `perf/solver-lambda` from latest `main`. **At most 2 commits**, subject line only, imperative, conventional prefix (e.g. `perf(solver): size workers to Lambda vCPUs and deterministic budget only`). Push the branch; **don't merge to `main` or deploy to the `baithak` stack**; the coordinator reviews and deploys.
- Don't touch `frontend/` except for an honest "reused plan" label if you add the cache, and leave the guest finder, exports and handoff files alone.

## Report back
A table of what you tried (setting → Lambda solve wall, click-to-done, objective, quality numbers, deterministic yes/no, sequential vs concurrent), what you kept and why, AWS cost impact, the branch name, commit hashes, and exact deploy steps for the winning setup (including any `template.yaml` changes).
