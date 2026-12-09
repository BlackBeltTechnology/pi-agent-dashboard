# package-providers.spec.ts — index

L3 for package-registered-provider-loading: Settings → Providers "From packages" + Add-ons install result + landing providers-ready (test-plan #F1–#F8). `page.route` serves a mutable `GET /api/package-providers`; `installFrameInjector` pushes `package_providers_changed` / `package_operation_complete` into the shell WebSocket. F8 asserts the setup indicator ("0 of 3") with `/api/models` stubbed. Not runnable outside the docker harness.

See change: package-registered-provider-loading.
