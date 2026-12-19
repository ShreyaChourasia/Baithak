# Architecture

```mermaid
flowchart LR
  U[Planner's browser] --> A[AWS Amplify Hosting<br/>React + Vite app]
  A -->|/api proxy, same origin| G[Amazon API Gateway<br/>HTTP API, throttled]
  G --> L[API Lambda<br/>FastAPI via Mangum]
  L -->|typed rules| B[Amazon Bedrock<br/>Nova 2 Lite, tool use]
  L -->|StartExecution| SF
  subgraph SF[AWS Step Functions: Plan]
    direction LR
    V[Validate] --> R[Read rules] --> S[Solve<br/>OR-Tools CP-SAT] --> E[Explain + diff] --> SV[Save]
  end
  SF --> SL[Plan step Lambda<br/>container image, 3 GB]
  L <--> D[(Amazon DynamoDB<br/>event index, tokens, runs)]
  SL <--> D
  L <--> S3[(Amazon S3<br/>event documents, plan history)]
  SL <--> S3
  EB[EventBridge Scheduler<br/>keep-warm every 5 min] -.-> L & SL
```

- **One container image** (`Dockerfile`) for both Lambdas, because OR-Tools is too big for a zip. The API Lambda runs the same FastAPI app as the laptop (`backend/dev_server.py`); the step Lambda runs `backend/lambda_steps.py`.
- **Plan workflow** (`statemachine/plan.asl.json`): each state calls the step Lambda with ids only. The event document lives in S3; the solver result passes between Solve, Explain and Save through S3 (`runs/<id>/`, deleted after a day). Any failure goes to `ReportFailure`, which writes a plain-language error to the run, so the UI never hangs.
- **One origin:** the browser calls `https://baithak.parthg.me/api/...`; an Amplify rewrite proxies it to API Gateway, so there is no CORS and no preflight. API responses are `Cache-Control: no-store`. API Gateway throttles: 20 req/s (burst 40) overall, 1 plan/s (burst 5).
- **Live progress:** every step writes its name and real duration to the run item in DynamoDB; the UI polls `GET /api/runs/{id}` and lights up the steps.
- **Why S3 for events:** a 400-guest event with plan history is larger than DynamoDB's 400 KB item limit. DynamoDB keeps the index (`EVENT#id`), guest-finder tokens (`TOKEN#token`) and runs (`RUN#id`, TTL one day).
- **Bedrock** is called only from the API Lambda when a rule is typed or a "Why here?" line is rephrased. If it fails, the basic parser takes over and the UI shows "AI offline". `/api/runtime` probes Bedrock with a 1-token call at most every 10 minutes, so the UI never claims AI that isn't working.
- **Standard workflow, not Express:** the console keeps a visual graph of every Plan run, which we show in the demo. The cost is negligible at this volume.
