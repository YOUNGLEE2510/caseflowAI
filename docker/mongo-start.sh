#!/bin/sh
set -eu
# Internal replica-set authentication; never print the key or commit it to Git.
: "${MONGO_REPLICA_KEY:?Run npm run docker:up to generate the replica key}"
umask 077
printf '%s' "$MONGO_REPLICA_KEY" > /tmp/caseflow-mongo-key
chown mongodb:mongodb /tmp/caseflow-mongo-key
chmod 400 /tmp/caseflow-mongo-key
exec /usr/local/bin/docker-entrypoint.sh mongod --auth --replSet rs0 --keyFile /tmp/caseflow-mongo-key
