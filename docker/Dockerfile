# repoio-service image (M1). Multi-stage: build the service jar with Maven, run it on a JRE as a non-root user.
# Pinned images (CLAUDE.md rule 7). Build from the repository root:  docker build -f docker/Dockerfile .
FROM maven:3.9.9-eclipse-temurin-17 AS build
WORKDIR /src
COPY . .
RUN mvn -B -q -pl repoio-service -am package -DskipTests

FROM eclipse-temurin:17.0.13_11-jre
RUN groupadd --system repoio && useradd --system --gid repoio --home /opt/repoio repoio
WORKDIR /opt/repoio
COPY --from=build /src/repoio-service/target/repoio-service-1.0.0-SNAPSHOT.jar app.jar
COPY repoio-service/src/main/resources/config.yml config.yml
USER repoio
EXPOSE 8585 8586
ENTRYPOINT ["java", "-jar", "app.jar", "server", "config.yml"]
