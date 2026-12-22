#!/usr/bin/env bash
# What the GitHub job runs. A new version of the code can be installed by
# uploading topic-news-code.zip: the workflow unpacks it before this script.
set -euo pipefail

npm ci
# Not the dashboard's test: it needs the articles its numbers came from, and
# publishers may change those later. That must not stop the news.
node --test test/lib.test.js

if [ -z "${DATABASE_URL:-}" ]; then
  docker run -d --name news-db -e POSTGRES_HOST_AUTH_METHOD=trust -p 5432:5432 postgres:17
  for _ in $(seq 30); do
    # Ask over the network: the setup phase only answers inside the container.
    docker exec news-db pg_isready -q -h 127.0.0.1 && break
    sleep 1
  done
  export DATABASE_URL=postgres://postgres@localhost:5432/postgres
fi

node local/update.mjs topic-news.html articles.json

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add -A
git diff --cached --quiet || git commit -m 'Update the news file'
git push

# Pushes made by a job don't update the github.io page, so ask for it.
gh api -X POST "repos/$GITHUB_REPOSITORY/pages/builds" || echo '::notice::The github.io page is not switched on, or could not be updated.'
