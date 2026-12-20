# roles-custom.spec.ts — index

L3 (fix-builtin-role-names-relay): Roles section shows Built-in/Custom groups (`@fast` in built-in) + "Add custom role" up to the scoped model picker, without persisting. extract-roles-from-core (P8): SESSION-LESS — no session spawned (feed `GET /api/plugins/roles/feed` is the transport); asserts no `request_roles` / `role_*` WS frame is sent.
