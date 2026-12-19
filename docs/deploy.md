# Deploy

Region `ap-south-1`. Stack `baithak`. Everything is in `template.yaml`; no console clicks are needed after credentials.

## One-time setup
1. Install AWS CLI v2, SAM CLI (`winget install Amazon.SAM-CLI`) and Docker Desktop (running).
2. `aws configure` with an IAM user's keys (not root), region `ap-south-1`.
3. Bedrock: Nova 2 Lite runs through the inference profile `global.amazon.nova-2-lite-v1:0`. Check with `aws bedrock list-inference-profiles --region ap-south-1`. A brand-new account may return "Your account is currently being verified" for a few hours; the app falls back to the basic parser until then.
4. New accounts cap Lambda memory at 3008 MB (the template uses 3008).

## Backend (API Gateway, Lambda, Step Functions, DynamoDB, S3, Amplify app)
```sh
sam build
sam deploy --guided      # first time: stack baithak, region ap-south-1, allow IAM role creation, save to samconfig.toml
sam deploy               # afterwards
```
Outputs: `ApiUrl`, `WebUrl`, `StateMachineArn`, `AmplifyAppId`.

## Frontend (Amplify Hosting)
```sh
python scripts/deploy_frontend.py    # builds, zips dist/, publishes to the Amplify branch "main"
```
Needs boto3 (`pip install -e ".[api]"`).

Amplify proxies `/api/*` to API Gateway, so the browser only talks to the site's own domain (no CORS).
Custom domain `baithak.parthg.me`: attached with `aws amplify create-domain-association`; Cloudflare holds 2 DNS-only CNAMEs (the subdomain and the certificate check). Keep both.

ECR keeps only the 3 newest images per function (lifecycle policy set once on the two SAM-managed repos; each deploy pushes a ~280 MB image).

## Check it
- `GET <ApiUrl>/api/runtime` returns `{"where": "aws", ...}`.
- Open `WebUrl` → Try the demo wedding → Plan seating. Step Functions console → `baithak-Plan` shows the run graph.

## CI/CD (GitHub Actions)
`.github/workflows/ci.yml`:
- **Every PR and push:** `test-python` (pytest on 3.12) and `test-frontend` (oxlint, build, vitest) run in parallel.
- **Push to `main`:** after both pass, `deploy` (environment `production`) assumes `baithak-github-deploy` over OIDC (no stored keys), runs `sam build` + `sam deploy`, publishes the frontend, then `scripts/smoke_live.py` checks the live site (runtime is AWS, demo event plans to `ok`). One deploy at a time; a running deploy is never cancelled. The role ARN defaults to the one below; a repo variable `AWS_DEPLOY_ROLE_ARN` overrides it.

One-time setup:
```sh
aws cloudformation deploy --template-file deploy/github-oidc.yaml --stack-name github-oidc-baithak \
  --capabilities CAPABILITY_NAMED_IAM --region ap-south-1     # add --parameter-overrides CreateOidcProvider=false ExistingProviderArn=... if the provider exists
```
Done on 19 Dec 2026: role `arn:aws:iam::550842784272:role/baithak-github-deploy`. It trusts only `main` pushes and the `production` environment (GitHub creates it on the first deploy run; no repo admin needed).
Keep the OIDC stack name outside `baithak*`: the deploy role may manage `baithak*` stacks. A repo admin should protect `main` and require `test-python` and `test-frontend` (both appear after the first run).

Rollback: a failed `sam deploy` is rolled back by CloudFormation. If the smoke test fails after a good deploy, revert the commit and push; the pipeline redeploys the previous code.

## Tear down
`sam delete --stack-name baithak --region ap-south-1` (empty the events bucket first if it has objects).
