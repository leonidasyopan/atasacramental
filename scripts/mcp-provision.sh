#!/usr/bin/env bash
set -euo pipefail

# Requires the explicitly authorized project-level roles described in MCP.md.
project="sacramentalmeeting"
region="southamerica-east1"
account="${MCP_GCLOUD_ACCOUNT:-yopanssudo@gmail.com}"
cloud=(gcloud --project="$project" --account="$account" --quiet)
runtime="ata-mcp-runtime@$project.iam.gserviceaccount.com"
builder="ata-mcp-build@$project.iam.gserviceaccount.com"

for secret in ata-mcp-preview-secret ata-mcp-pat-pepper; do
  if ! "${cloud[@]}" secrets describe "$secret" >/dev/null 2>&1; then
    "${cloud[@]}" secrets create "$secret" --replication-policy=user-managed --locations="$region"
  fi
  if ! "${cloud[@]}" secrets versions describe 1 --secret="$secret" >/dev/null 2>&1; then
    # Values travel directly from CSPRNG to Secret Manager; never stdout/logs/argv.
    openssl rand -hex 32 | "${cloud[@]}" secrets versions add "$secret" --data-file=-
  fi
  "${cloud[@]}" secrets add-iam-policy-binding "$secret" --member="serviceAccount:$runtime" --role=roles/secretmanager.secretAccessor --format='value(etag)'
done

"${cloud[@]}" firestore fields ttls update expiresAt --collection-group=mcpReceipts --enable-ttl --database='(default)' --async
"${cloud[@]}" firestore fields ttls update expiresAt --collection-group=mcpApiKeys --enable-ttl --database='(default)' --async

# The source bucket is private, short-lived and contains only .gcloudignore allowlisted files.
"${cloud[@]}" storage buckets update "gs://$project-mcp-build-source" --lifecycle-file=infra/mcp/source-lifecycle.json
"${cloud[@]}" storage buckets add-iam-policy-binding "gs://$project-mcp-build-source" --member="serviceAccount:$builder" --role=roles/storage.objectViewer --format='value(etag)'
echo 'MCP secrets, expiry policies and source-bucket permissions prepared.'
