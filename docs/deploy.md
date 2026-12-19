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

## Tear down
`sam delete --stack-name baithak --region ap-south-1` (empty the events bucket first if it has objects).
