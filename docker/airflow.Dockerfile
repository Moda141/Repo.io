# repoio-airflow: Airflow 3.4 (ADR-0005) with the Repo.io pull DAGs. Extra packages installed without touching
# Airflow's own pinned dependencies.
FROM apache/airflow:3.4.0-python3.11
COPY --chown=airflow:root ingestion/fastapi /tmp/repoio-ingest
RUN pip install --no-cache-dir --no-deps /tmp/repoio-ingest confluent-kafka==2.10.0
COPY ingestion/airflow/dags /opt/airflow/dags
# Company root certificates from the certs folder (docker/airflow/entrypoint.sh)
COPY --chmod=0755 docker/airflow/entrypoint.sh /opt/repoio/entrypoint.sh
ENTRYPOINT ["/opt/repoio/entrypoint.sh"]
