#!/bin/bash
set -euo pipefail
cd /opt/mmo-source
state=/opt/mmo
sha=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
[[ $sha =~ ^[0-9a-f]{40}$ ]]
if [[ -f $state/live && $(cat "$state/live") == "$sha" ]]; then exit 0; fi
echo "Deploying $sha"
git fetch --depth=1 origin refs/heads/main
[[ $(git rev-parse FETCH_HEAD) == "$sha" ]] || exit 1
git checkout --detach -f "$sha"
compose() {
  docker compose -p mmo --env-file "$state/.env.deploy" -f "$1" "${@:2}"
}
for name in game web; do
  docker tag "$(docker inspect -f '{{.Image}}' mmo-$name-1)" "mmo-$name:previous"
done
export COMPOSE_PARALLEL_LIMIT=1
compose compose.yaml build game web
host=$(sed -n 's/^SITE_ADDRESS=//p' "$state/.env.deploy")
ready() {
  curl -fsS --max-time 8 --resolve "$host:443:127.0.0.1" "https://$host/" -o /dev/null &&
  curl -fsS --max-time 8 --resolve "$host:443:127.0.0.1" "https://$host/mmo/healthz" -o /dev/null
}
if compose compose.yaml up -d --no-build --wait --wait-timeout 90; then
  for attempt in {1..12}; do
    if ready; then
      cp compose.yaml "$state/compose.yaml"
      echo "$sha" > "$state/live"
      echo "Live $sha"
      docker buildx prune -f --filter "until=48h" >/dev/null || true
      exit 0
    fi
    sleep 3
  done
fi
echo "Deployment failed, restoring previous images" >&2
for name in game web; do docker tag "mmo-$name:previous" "mmo-$name:latest"; done
compose "$state/compose.yaml" up -d --no-build
exit 1
