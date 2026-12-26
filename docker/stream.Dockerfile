# repoio-stream: the mastering job (Spark 4.0.5 local mode, PySpark, Iceberg 1.10, GE, Splink). Pinned (rule 7).
FROM maven:3.9.9-eclipse-temurin-17 AS jars
WORKDIR /jars
COPY repoio-stream/jars/pom.xml pom.xml
RUN mvn -B -q org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies -DoutputDirectory=/jars/out -DincludeScope=runtime \
 && rm -f /jars/out/spark-sql_* /jars/out/spark-core_* /jars/out/spark-catalyst_* /jars/out/scala-library-* \
          /jars/out/slf4j-api-* /jars/out/hadoop-client-* /jars/out/spark-tags_* /jars/out/spark-unsafe_* \
          /jars/out/spark-network-* /jars/out/spark-common-utils_* /jars/out/spark-launcher_* /jars/out/spark-kvstore_*

FROM python:3.11.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless procps \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system repoio && useradd --system --gid repoio --create-home repoio
ENV JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 PYTHONPATH=/opt/repoio/python PYTHONUNBUFFERED=1
COPY repoio-stream/requirements.lock /opt/repoio/requirements.lock
RUN pip install --no-cache-dir -r /opt/repoio/requirements.lock
COPY --from=jars /jars/out/ /opt/repoio/jars/
COPY repoio-stream/python/ /opt/repoio/python/
COPY repoio-stream/config/ /opt/repoio/config/
COPY repoio-stream/entrypoint.sh repoio-stream/spark-args.sh /opt/repoio/
RUN mkdir -p /var/lib/repoio-stream && chown repoio:repoio /var/lib/repoio-stream
USER repoio
ENTRYPOINT ["/opt/repoio/entrypoint.sh"]
