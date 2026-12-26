# A nightly copy of the whole Lakehouse bucket, each in its own UTC timestamp directory (openspec/changes/system-settings).
# Written into production.yml by scripts/make-production.py. The setting comes from the database's backup service.
B=${BACKUPS:-/backups}
mkdir -p "$B/lakehouse"
printf '[default]\ns3 =\n    addressing_style = path\n' > /tmp/aws-config
export AWS_CONFIG_FILE=/tmp/aws-config
while true; do
  state=off; keep=14
  read -r state keep < "$B/policy" 2>/dev/null || true
  # The database's dump comes first: the catalog in it names lake files, and only a copy started after the dump is sure
  # to hold them (scripts/oci/repoio-restore.sh pairs the two). No dump of the last 3 hours: wait for the next one.
  if [ "$state" = on ] && [ -z "$(find "$B/lakehouse" -mindepth 2 -maxdepth 2 -type f -name .complete -mmin -1380)" ] \
     && [ -n "$(find "$B" -maxdepth 1 -name 'repoio-*.sql.gz' -mmin -180)" ]; then
    dest=$B/lakehouse/$(date -u +%Y%m%d-%H%M%S)
    mkdir "$dest"
    if aws s3 sync s3://repoio "$dest" --endpoint-url "$REPOIO_S3_ENDPOINT" --no-progress --only-show-errors; then
      touch "$dest/.complete"
      echo "Lakehouse backup completed: $dest"
      ls -1d "$B"/lakehouse/*/.complete | sort -r | tail -n +$((keep + 1)) | while read -r old; do rm -rf -- "${old%/.complete}"; done
    else
      echo "Lakehouse backup failed: $dest" >&2
      rm -rf -- "$dest"
    fi
  fi
  sleep "${EVERY:-3600}"
done
