"""Build the frontend and publish it to Amplify Hosting (manual deploy, no Git hookup).

Usage: python scripts/deploy_frontend.py [stack-name]   (needs AWS credentials, npm, and a deployed SAM stack)
"""
import io
import os
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

import boto3

STACK = sys.argv[1] if len(sys.argv) > 1 else "baithak"
REGION = os.environ.get("AWS_REGION", "ap-south-1")
FRONT = Path(__file__).resolve().parents[1] / "frontend"

out = {o["OutputKey"]: o["OutputValue"] for o in
       boto3.client("cloudformation", region_name=REGION).describe_stacks(StackName=STACK)["Stacks"][0]["Outputs"]}
npm = "npm.cmd" if os.name == "nt" else "npm"
# Same-origin build: Amplify rewrites /api/* to API Gateway (template.yaml FrontendApp CustomRules).
subprocess.run([npm, "run", "build"], cwd=FRONT, check=True, env={k: v for k, v in os.environ.items() if k != "VITE_API_BASE"})

buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
    for f in (FRONT / "dist").rglob("*"):
        if f.is_file():
            z.write(f, f.relative_to(FRONT / "dist").as_posix())

amp = boto3.client("amplify", region_name=REGION)
dep = amp.create_deployment(appId=out["AmplifyAppId"], branchName="main")
urllib.request.urlopen(urllib.request.Request(dep["zipUploadUrl"], data=buf.getvalue(), method="PUT",
                                              headers={"Content-Type": "application/zip"}))
amp.start_deployment(appId=out["AmplifyAppId"], branchName="main", jobId=dep["jobId"])
while (status := amp.get_job(appId=out["AmplifyAppId"], branchName="main", jobId=dep["jobId"])["job"]["summary"]["status"]) in ("PENDING", "RUNNING"):
    time.sleep(3)
print(status, out["WebUrl"])
sys.exit(status != "SUCCEED")
