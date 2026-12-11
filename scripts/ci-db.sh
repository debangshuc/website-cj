#!/usr/bin/env bash
# Retro Chibi Inventory — disposable PostgreSQL 18 helper for Linux CI and local checks.
#
# Usage:
#   scripts/ci-db.sh start    # initdb (if missing) and start the cluster
#   scripts/ci-db.sh apply    # test-only auth stub + migrations + reference seed
#   scripts/ci-db.sh reset    # destroy the disposable cluster and rebuild it
#   scripts/ci-db.sh stop     # stop the cluster
#   scripts/ci-db.sh status   # report whether the cluster accepts connections
#
# No Docker and no local Supabase stack. This is a fast syntax/API smoke check only;
# the new hosted Supabase project remains the database source of truth.
#
# Override defaults with environment variables:
#   PGDATA (default: ${RUNNER_TEMP:-/tmp}/retro-chibi-pg18)
#   PGPORT (default: 55432), PGUSER (default: postgres), PGDATABASE (default: retro_chibi)
#   PG_BIN (default: pg_config --bindir, then /usr/lib/postgresql/18/bin)
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGPORT="${PGPORT:-55432}"
export PGUSER="${PGUSER:-postgres}"
export PGDATABASE="${PGDATABASE:-retro_chibi}"
export PGDATA="${PGDATA:-${RUNNER_TEMP:-/tmp}/retro-chibi-pg18}"

usage() {
  sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

resolve_pg_bin() {
  if [ -n "${PG_BIN:-}" ]; then
    if [ -x "${PG_BIN}/initdb" ] && "${PG_BIN}/initdb" --version 2>/dev/null | grep -qE '^initdb \(PostgreSQL\) 18\.'; then
      printf '%s\n' "${PG_BIN}"
      return
    fi
    echo "PG_BIN does not contain PostgreSQL 18 binaries: ${PG_BIN}" >&2
    exit 1
  fi

  # Debian/Ubuntu PGDG installs versioned binaries here. Prefer 18 explicitly so a
  # preinstalled PostgreSQL 16 (and its pg_config) can never win on a CI runner.
  local candidate
  for candidate in /usr/lib/postgresql/18/bin; do
    if [ -x "${candidate}/initdb" ]; then
      printf '%s\n' "${candidate}"
      return
    fi
  done

  if command -v pg_config >/dev/null 2>&1; then
    candidate="$(pg_config --bindir)"
    if [ -x "${candidate}/initdb" ] && pg_config --version | grep -qE '^PostgreSQL 18\.'; then
      printf '%s\n' "${candidate}"
      return
    fi
  fi

  echo "PostgreSQL 18 binaries not found. Install PostgreSQL 18 or set PG_BIN=/usr/lib/postgresql/18/bin." >&2
  exit 1
}

PGBIN="$(resolve_pg_bin)"
INITDB="${PGBIN}/initdb"
PG_CTL="${PGBIN}/pg_ctl"
PSQL="${PGBIN}/psql"
CREATEDB="${PGBIN}/createdb"
PG_ISREADY="${PGBIN}/pg_isready"

for binary in "${INITDB}" "${PG_CTL}" "${PSQL}" "${CREATEDB}" "${PG_ISREADY}"; do
  if [ ! -x "${binary}" ]; then
    echo "Missing PostgreSQL binary: ${binary}" >&2
    exit 1
  fi
done

is_ready() {
  "${PG_ISREADY}" --host "${PGHOST}" --port "${PGPORT}" --quiet >/dev/null 2>&1
}

psql_file() {
  local file="$1"
  echo "==> ${file#"${ROOT_DIR}/"}"
  "${PSQL}" \
    --host "${PGHOST}" \
    --port "${PGPORT}" \
    --username "${PGUSER}" \
    --dbname "${PGDATABASE}" \
    --no-password \
    --set ON_ERROR_STOP=1 \
    --file "${file}" >/dev/null
}

start_db() {
  if [ ! -s "${PGDATA}/PG_VERSION" ]; then
    echo "==> initdb ${PGDATA}"
    mkdir -p "${PGDATA}"
    "${INITDB}" \
      --pgdata "${PGDATA}" \
      --username "${PGUSER}" \
      --auth=trust \
      --encoding=UTF8 \
      --no-locale >/dev/null
  fi

  if "${PG_CTL}" --pgdata "${PGDATA}" status >/dev/null 2>&1; then
    echo "PostgreSQL is already running (${PGHOST}:${PGPORT})"
  else
    echo "==> starting PostgreSQL on ${PGHOST}:${PGPORT}"
    # Debian/Ubuntu builds default the Unix socket directory to
    # /var/run/postgresql, which is owned by the postgres system user and is not
    # writable by the CI runner. Keep sockets inside the disposable data
    # directory so the server can create its socket and lock file.
    if ! "${PG_CTL}" \
      --pgdata "${PGDATA}" \
      --log "${PGDATA}/server.log" \
      --options "-p ${PGPORT} -h ${PGHOST} -k ${PGDATA}" \
      --wait start >>"${PGDATA}/pg_ctl.log" 2>&1 </dev/null; then
      echo "PostgreSQL failed to start; see logs below." >&2
      echo "--- ${PGDATA}/pg_ctl.log ---" >&2
      sed -n '1,120p' "${PGDATA}/pg_ctl.log" >&2 || true
      if [ -s "${PGDATA}/server.log" ]; then
        echo "--- ${PGDATA}/server.log ---" >&2
        sed -n '1,120p' "${PGDATA}/server.log" >&2 || true
      fi
      exit 1
    fi
  fi

  local attempt=0
  until is_ready; do
    attempt=$((attempt + 1))
    if [ "${attempt}" -ge 30 ]; then
      echo "PostgreSQL did not become ready; see ${PGDATA}/server.log" >&2
      exit 1
    fi
    sleep 1
  done

  local exists
  exists="$("${PSQL}" \
    --host "${PGHOST}" \
    --port "${PGPORT}" \
    --username "${PGUSER}" \
    --dbname postgres \
    --no-password \
    --tuples-only \
    --no-align \
    --command "select 1 from pg_database where datname = '${PGDATABASE}'" | tr -d '[:space:]')"

  if [ "${exists}" != "1" ]; then
    echo "==> creating database ${PGDATABASE}"
    "${CREATEDB}" \
      --host "${PGHOST}" \
      --port "${PGPORT}" \
      --username "${PGUSER}" \
      --owner "${PGUSER}" \
      "${PGDATABASE}"
  fi

  echo "PostgreSQL ready: postgresql://${PGUSER}@${PGHOST}:${PGPORT}/${PGDATABASE}"
}

apply_db() {
  is_ready || start_db

  psql_file "${ROOT_DIR}/supabase/tests/fnd03_local_postgres_setup.sql"

  local migration
  for migration in "${ROOT_DIR}"/supabase/migrations/*.sql; do
    psql_file "${migration}"
  done

  psql_file "${ROOT_DIR}/supabase/seed.sql"
  echo "Database prepared (auth stub, migrations and reference seed)."
}

stop_db() {
  if [ ! -s "${PGDATA}/PG_VERSION" ]; then
    echo "No cluster at ${PGDATA}"
    return
  fi

  if "${PG_CTL}" --pgdata "${PGDATA}" status >/dev/null 2>&1; then
    echo "==> stopping PostgreSQL (${PGDATA})"
    "${PG_CTL}" --pgdata "${PGDATA}" --mode fast --wait stop
  else
    echo "PostgreSQL is not running (${PGDATA})"
  fi
}

reset_db() {
  case "${PGDATA}" in
    "" | "/" | "${HOME}")
      echo "Refusing to remove unsafe PGDATA: ${PGDATA}" >&2
      exit 1
      ;;
  esac

  stop_db || true
  echo "==> removing disposable cluster ${PGDATA}"
  rm -rf -- "${PGDATA}"
  start_db
  apply_db
}

case "${1:-}" in
  start) start_db ;;
  apply) apply_db ;;
  reset) reset_db ;;
  stop) stop_db ;;
  status)
    if is_ready; then
      echo "PostgreSQL ready: postgresql://${PGUSER}@${PGHOST}:${PGPORT}/${PGDATABASE}"
    else
      echo "PostgreSQL is not ready (${PGHOST}:${PGPORT})"
      exit 1
    fi
    ;;
  *)
    usage
    exit 1
    ;;
esac
