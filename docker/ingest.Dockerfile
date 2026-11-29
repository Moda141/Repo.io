# repoio-ingest: FastAPI push ingest (M2). Pinned dependencies (rule 7).
FROM python:3.11.11-slim
RUN groupadd --system repoio && useradd --system --gid repoio repoio
WORKDIR /opt/repoio
COPY ingestion/fastapi/ /opt/repoio/
RUN pip install --no-cache-dir .
USER repoio
EXPOSE 8000
CMD ["uvicorn", "repoio_ingest.app:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
