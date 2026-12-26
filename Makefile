.PHONY: bootstrap dev start stop reset smoke logs lint test clean help

help:
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
	awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-24s\033[0m %s\n", $$1, $$2}'

bootstrap: ## One-time setup: the commit hooks
	@pre-commit install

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

lint: ## Formatting and lint of what changed, as the commit hooks do
	@pre-commit run

test: ## Unit and integration tests (Testcontainers needs Docker)
	@mvn -B verify

clean: ## Remove build output
	@mvn -q clean
