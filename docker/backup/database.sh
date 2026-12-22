# The control plane's nightly dump, the backup setting for both services, and the status the console shows
# (openspec/changes/system-settings). Written into production.yml by scripts/make-production.py.
B=${BACKUPS:-/backups}
mkdir -p "$B/lakehouse"
q() { psql -qAtX -v ON_ERROR_STOP=1 -c "$1"; }
while true; do
  # "on 14": the setting saved in System configuration, or the default. A database not ready keeps the last one read.
  if p=$(q "SELECT coalesce((SELECT CASE WHEN (value->>'enabled')::boolean THEN 'on ' ELSE 'off ' END || (value->>'copies')::int FROM system_setting WHERE section = 'backup'), 'on 14')"); then
    echo "$p" > "$B/policy.tmp" && mv "$B/policy.tmp" "$B/policy"
  fi
  read -r state keep < "$B/policy" 2>/dev/null || { state=off; keep=14; }
  if [ "$state" = on ] && [ -z "$(find "$B" -maxdepth 1 -name 'repoio-*.sql.gz' -mmin -1380)" ]; then
    f=$B/repoio-$(date +%Y%m%d-%H%M).sql.gz
    # the dump's own exit code decides, not gzip's
    if { pg_dumpall || touch "$f.failed"; } | gzip > "$f.tmp" && [ ! -e "$f.failed" ]; then
      mv "$f.tmp" "$f" && echo "Database backup completed: $f"
      ls -1 "$B"/repoio-*.sql.gz | sort -r | tail -n +$((keep + 1)) | while read -r old; do rm -f -- "$old"; done
    else
      rm -f -- "$f.tmp" "$f.failed"; echo "Database backup failed" >&2
    fi
  fi
  free=$(df -Pk "$B" | awk 'NR==2 {print $4}')
  report() { # kind, copies, newest
    at=NULL; size=NULL
    if [ -n "$3" ]; then at="to_timestamp($(stat -c %Y "$3"))"; size=$(du -sk "${3%/.complete}" | cut -f1); fi
    q "INSERT INTO backup_status (kind, last_at, copies, size_kb, free_kb, checked_at) VALUES ('$1', $at, $2, $size, $free, now())
       ON CONFLICT (kind) DO UPDATE SET last_at = EXCLUDED.last_at, copies = EXCLUDED.copies, size_kb = EXCLUDED.size_kb,
       free_kb = EXCLUDED.free_kb, checked_at = now()" || true
  }
  report database "$(ls -1 "$B"/repoio-*.sql.gz 2>/dev/null | wc -l)" "$(ls -1 "$B"/repoio-*.sql.gz 2>/dev/null | sort | tail -n 1)"
  report lakehouse "$(ls -1 "$B"/lakehouse/*/.complete 2>/dev/null | wc -l)" "$(ls -1 "$B"/lakehouse/*/.complete 2>/dev/null | sort | tail -n 1)"
  sleep "${EVERY:-3600}"
done
