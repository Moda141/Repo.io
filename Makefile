.PHONY: bootstrap dev start stop reset smoke logs lint test test-integration dist \
        build-service build-ui build-ingestion deploy-staging deploy-prod \
        clean help
VERSION := 1.0.0-SNAPSHOT
IMAGE := nahdetmisr/repoio

help:
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
	awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-24s\033[0m %s\n", $$1, $$2}'

bootstrap: ## One-time setup: hooks, codegen, docker base images
	@pre-commit install
	@./mvnw -pl repoio-spec generate-sources
	@docker compose -f docker/compose/base.yml pull

dev: ## Local Docker: the full stack, console on http://localhost:8585 — first sign-in admin / admin
	@docker compose -f docker/compose/dev.yml up -d --build

start: dev ## Same as dev until more services join (M2)

stop: ## Stop the local stack, keep the database
	@docker compose -f docker/compose/dev.yml down

reset: ## Stop the local stack and delete its database volume
	@docker compose -f docker/compose/dev.yml down -v

smoke: ## Smoke test the running local stack (sign-in, import, create → submit → approve)
	@./scripts/smoke-m1.sh

logs: ## Tail service logs
	@docker compose -f docker/compose/dev.yml logs -f repoio-service

lint: ## Run all linters
	@./mvnw spotless:check
	@cd ingestion && ruff check . && black --check .
	@cd repoio-ui/src/main/resources/ui && yarn lint

test: ## Unit and integration tests (Testcontainers needs Docker)
	@mvn -B verify

test-integration: ## Integration tests
	@./mvnw -pl repoio-integration-tests verify -Pintegration

build-service:
	@./mvnw -pl repoio-service -am package -DskipTests

build-ui:
	@cd repoio-ui/src/main/resources/ui && yarn install --immutable && yarn build

build-ingestion:
	@cd ingestion && python -m build

dist: build-service build-ui build-ingestion ## Release tarball + Docker image
	@./mvnw -pl repoio-dist package
	@docker build -t $(IMAGE):$(VERSION) -f docker/Dockerfile .

deploy-staging:
	@helm upgrade --install repoio ./charts/repoio -n repoio-staging --set image.tag=$(VERSION)

deploy-prod:
	@helm upgrade --install repoio ./charts/repoio -n repoio --set image.tag=$(VERSION)

clean:
	@./mvnw clean
