#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
export TURN_URL='turn:127.0.0.1:3478?transport=tcp'
TURN_SECRET=$(openssl rand -hex 32)
export TURN_SECRET
relay=$(docker run -d --rm -p 127.0.0.1:3478:3478/tcp coturn/coturn:4.6.3 \
  -n --no-cli --no-tls --no-dtls --no-udp --realm=localhost \
  --use-auth-secret --static-auth-secret="$TURN_SECRET" --no-multicast-peers)
trap 'docker stop "$relay" >/dev/null' EXIT
npm start
