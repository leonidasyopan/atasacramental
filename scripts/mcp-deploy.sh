#!/usr/bin/env bash
set -euo pipefail

# Run after provisioning and configuring the OAuth provider. No secrets in argv.
mode="${MCP_AUTH_MODE:-pat}"
[[ "$mode" == pat || "$mode" == oauth || "$mode" == hybrid ]] || { echo 'Invalid MCP_AUTH_MODE' >&2; exit 1; }
project="${MCP_PROJECT:-sacramentalmeeting}"
region="${MCP_REGION:-southamerica-east1}"
account="${MCP_GCLOUD_ACCOUNT:-yopanssudo@gmail.com}"
service="ata-mcp"
tag="${MCP_IMAGE_TAG:-$(git rev-parse --short=12 HEAD)}"
image="$region-docker.pkg.dev/$project/ata-mcp/server:$tag"
number=$(gcloud projects describe "$project" --account="$account" --quiet --format='value(projectNumber)')
resource="https://$service-$number.$region.run.app/mcp"
envvars="GOOGLE_CLOUD_PROJECT=$project,MCP_BIND_HOST=0.0.0.0,NODE_ENV=production,MCP_RESOURCE_URL=$resource,MCP_AUTH_MODE=$mode"
secretvars="MCP_PREVIEW_SECRET=ata-mcp-preview-secret:1"
if [[ "$mode" != oauth ]]; then secretvars="$secretvars,MCP_PAT_PEPPER=ata-mcp-pat-pepper:1"; fi

# Fail before building/deploying if OAuth discovery or public keys are invalid.
if [[ "$mode" != pat ]]; then
  : "${MCP_OAUTH_ISSUER:?Set the exact HTTPS OAuth issuer}"
  issuer="$MCP_OAUTH_ISSUER"
  jwks="${MCP_OAUTH_JWKS_URL:-${issuer%/}/.well-known/jwks.json}"
  MCP_RESOURCE_URL="$resource" MCP_OAUTH_JWKS_URL="$jwks" node scripts/harness/mcp-oauth-preflight.mjs
  envvars="$envvars,MCP_OAUTH_ISSUER=$issuer,MCP_OAUTH_JWKS_URL=$jwks"
fi

if [[ "${MCP_SKIP_BUILD:-0}" != "1" ]]; then
  npm run verify
  gcloud builds submit . --config=infra/mcp/cloudbuild.yaml \
    --project="$project" --account="$account" --region="$region" --quiet \
    --service-account="projects/$project/serviceAccounts/ata-mcp-build@$project.iam.gserviceaccount.com" \
    --gcs-source-staging-dir="gs://$project-mcp-build-source/source" \
    --substitutions="_REGION=$region,_REPOSITORY=ata-mcp,_TAG=$tag"
fi

# Resolve to an immutable digest. Never deploy an unpinned moving tag.
digest=$(gcloud artifacts docker images describe "$image" --project="$project" --account="$account" --quiet --format='value(image_summary.digest)')
[[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo 'Invalid image digest' >&2; exit 1; }
repository="${image%:*}"
gcloud run deploy "$service" --image="$repository@$digest" \
  --project="$project" --account="$account" --region="$region" --quiet \
  --service-account="ata-mcp-runtime@$project.iam.gserviceaccount.com" \
  --allow-unauthenticated --ingress=all --execution-environment=gen2 \
  --cpu=1 --memory=512Mi --min=0 --max=1 --concurrency=20 --timeout=60 \
  --set-env-vars="$envvars" \
  --set-secrets="$secretvars" \
  --labels=app=ata-sacramental,component=mcp,environment=production

MCP_AUTH_MODE="$mode" MCP_WEB_ORIGIN="https://$project.web.app" node scripts/harness/mcp-live-smoke.mjs "$resource"
echo "MCP deployed: $resource"
