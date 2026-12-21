# 77-roles-write-api-sessionless.sh — index

L2 (#C19, task 6.24). Throwaway HOME, ZERO sessions: `POST /api/plugins/roles/batch` (preset Anthropic) + `/preset` load Proxy → 2xx; disk: preset write + `activePreset:"Proxy"`, creds intact, mode 0600; `GET /api/roles` reflects both. Ports 18877/19877. See change: extract-roles-from-core.
