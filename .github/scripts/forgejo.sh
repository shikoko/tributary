#!/usr/bin/env bash
# Runs a Forgejo or Gitea server in Docker for the `server_` tests in
# src-tauri/tests/forgejo.rs, at https://git.studio.test:3000 (Gitea at
# https://code.studio.test:3001): a name that doesn't say what the server runs, so Tributary
# has to find out. Its certificate comes from a test authority made here, and two people have
# access tokens: maya, who owns the repositories, and rosa, who reviews. A runner beside it
# runs their workflows' jobs, with `runs-on: tests`, in its own container.
#
#   .github/scripts/forgejo.sh [forgejo|gitea]    (on Linux, with Docker and sudo)
#
# It adds the name to /etc/hosts and the authority to the system's certificates, which git
# and Tributary both trust: it's meant for a throwaway computer, like GitHub's runners. The
# tests read the server and the tokens from TRIBUTARY_FORGEJO_HOST, TRIBUTARY_FORGEJO_TOKEN
# and TRIBUTARY_FORGEJO_REVIEWER_TOKEN, written to $GITHUB_ENV (or printed, to export).
set -euo pipefail

# What it runs, which is also the name of its container and of its command.
app=${1:-forgejo}
case $app in
  forgejo)
    host=git.studio.test
    port=3000
    # Forgejo's own image, of the version Codeberg runs.
    image=data.forgejo.org/forgejo/forgejo:17.0.2@sha256:879f4f10a98e3e167b32cde5f7ae3af0163d50bfacf567559a27a0e95a95670c
    runner=data.forgejo.org/forgejo/runner:13.3.0@sha256:99467ac759767c1e47088d766dc452d70a64cd737b077e9a374cf97927c2f015
    ;;
  gitea)
    host=code.studio.test
    port=3001
    image=docker.io/gitea/gitea:28.5.0@sha256:619803f3608fee9d3689e7747343f09ca341230a0c32122740802609b097fa3d
    runner=docker.io/gitea/runner:6.2.1@sha256:cb9bf40fc1909f1443920a6970ebfa084a1285f2df0cbef884018a373ef0bbf0
    ;;
  *)
    echo "::error::There's no $app to run: forgejo or gitea."
    exit 1
    ;;
esac

retry() {
  for attempt in 1 2 3; do
    "$@" && return
    echo "::warning::$* failed (attempt $attempt of 3)."
    sleep 10
  done
  return 1
}

# The test authority, and the server's certificate from it (valid for two days), in a folder
# of its own that the server sees.
certs=$(mktemp -d)
mkdir "$certs/server"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 2 \
  -subj "/CN=Tributary tests ($app)" -keyout "$certs/ca.key" -out "$certs/ca.crt" 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -subj "/CN=$host" -keyout "$certs/server/server.key" -out "$certs/server.csr" 2>/dev/null
printf 'subjectAltName=DNS:%s\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' "$host" >"$certs/server.ext"
openssl x509 -req -in "$certs/server.csr" -CA "$certs/ca.crt" -CAkey "$certs/ca.key" -CAcreateserial \
  -days 2 -extfile "$certs/server.ext" -out "$certs/server/server.crt" 2>/dev/null
openssl verify -CAfile "$certs/ca.crt" "$certs/server/server.crt"
# The server reads them as its own user, inside the container.
chmod a+rx "$certs/server"
chmod a+r "$certs/server/server.crt" "$certs/server/server.key"

echo "127.0.0.1 $host" | sudo tee -a /etc/hosts >/dev/null
sudo cp "$certs/ca.crt" /usr/local/share/ca-certificates/"tributary-tests-$app.crt"
sudo update-ca-certificates >/dev/null

retry docker pull --quiet "$image"
retry docker pull --quiet "$runner"
settings=${app^^}
docker run --detach --name "$app" --publish "$port:$port" --volume "$certs/server:/certs:ro" \
  --env "$settings"__server__PROTOCOL=https \
  --env "$settings"__server__DOMAIN="$host" \
  --env "$settings"__server__HTTP_PORT="$port" \
  --env "$settings"__server__ROOT_URL="https://$host:$port/" \
  --env "$settings"__server__CERT_FILE=/certs/server.crt \
  --env "$settings"__server__KEY_FILE=/certs/server.key \
  --env "$settings"__server__DISABLE_SSH=true \
  --env "$settings"__security__INSTALL_LOCK=true \
  --env "$settings"__service__DISABLE_REGISTRATION=true \
  --env "$settings"__database__DB_TYPE=sqlite3 \
  --env "$settings"__repository__DEFAULT_BRANCH=main \
  --env "$settings"__log__LEVEL=Warn \
  "$image" >/dev/null

for _ in $(seq 120); do
  curl --silent --fail "https://$host:$port/api/v1/version" >/dev/null && break
  sleep 1
done
if ! version=$(curl --silent --fail "https://$host:$port/api/v1/version"); then
  docker logs "$app"
  echo "::error::$app didn't start."
  exit 1
fi
echo "$app answers at https://$host:$port: $version"

# The server's command line, as the user it runs as.
command_line() {
  docker exec --user 1000 "$app" "$app" "$@" --config /data/gitea/conf/app.ini
}
person() {
  command_line admin user create --username "$1" --fullname "$2" --email "$1@studio.test" \
    --password "$(openssl rand -hex 16)" --must-change-password=false "${@:3}" >/dev/null
  command_line admin user generate-access-token --username "$1" --token-name tests --scopes all --raw
}
maya=$(person maya "Maya Chen" --admin)
rosa=$(person rosa "Rosa Bell")

# The runner has what the jobs need (a shell), so they run in its container rather than in
# one each.
mkdir "$certs/runner"
cp "$certs/ca.crt" "$certs/runner/ca.crt"
run_runner() {
  chmod a+rx "$certs/runner"
  chmod a+r "$certs/runner"/*
  docker run --detach --name "$app-runner" --add-host "$host:host-gateway" \
    --volume "$certs/runner:/config:ro" --env SSL_CERT_FILE=/config/ca.crt "$@" >/dev/null
}
if [ "$app" = forgejo ]; then
  # The server knows it by a secret made here.
  secret=$(openssl rand -hex 20)
  uuid=$(command_line forgejo-cli actions register --name tests --labels tests --secret "$secret")
  cat >"$certs/runner/config.yml" <<EOF
server:
  connections:
    tests:
      url: https://$host:$port/
      uuid: $uuid
      token: $secret
      labels: ["tests:host"]
runner:
  fetch_interval: 1s
EOF
  run_runner "$runner" forgejo-runner daemon --config /config/config.yml
else
  printf 'runner:\n  fetch_interval: 1s\n' >"$certs/runner/config.yml"
  run_runner --env CONFIG_FILE=/config/config.yml --env GITEA_RUNNER_NAME=tests \
    --env GITEA_RUNNER_LABELS=tests:host --env GITEA_INSTANCE_URL="https://$host:$port" \
    --env GITEA_RUNNER_REGISTRATION_TOKEN="$(command_line actions generate-runner-token)" "$runner"
fi
for _ in $(seq 30); do
  docker logs "$app-runner" 2>&1 | grep --quiet "declare.* successfully" && break
  sleep 1
done
if ! docker logs "$app-runner" 2>&1 | grep --quiet "declare.* successfully"; then
  docker logs "$app-runner"
  echo "::error::$app's runner didn't start."
  exit 1
fi
echo "Its runner is ready."

say() {
  if [ -n "${GITHUB_ENV:-}" ]; then
    echo "$1=$2" >>"$GITHUB_ENV"
  else
    echo "export $1=$2"
  fi
}
if [ -n "${GITHUB_ENV:-}" ]; then
  echo "::add-mask::$maya"
  echo "::add-mask::$rosa"
fi
say TRIBUTARY_FORGEJO_HOST "$host:$port"
say TRIBUTARY_FORGEJO_TOKEN "$maya"
say TRIBUTARY_FORGEJO_REVIEWER_TOKEN "$rosa"
