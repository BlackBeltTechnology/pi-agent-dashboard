# baseline-content-security-policy Specification

## Purpose

Apply a baseline Content-Security-Policy header to the dashboard server's own responses as defense in depth, constraining script execution and framing. The rollout is staged via the `PI_DASHBOARD_CSP` environment variable so the policy can be observed in report-only mode before being enforced, or disabled entirely. Proxied/embedded prefixes are skipped so their own policies are not overwritten.

## Requirements

### Requirement: Staged CSP mode resolution

The server SHALL resolve the CSP mode from the `PI_DASHBOARD_CSP` environment variable into one of three modes: `off`, `report`, or `enforce`. Unrecognized or unset values SHALL resolve to `report`.

#### Scenario: Default when unset
- **WHEN** `PI_DASHBOARD_CSP` is not set
- **THEN** the mode SHALL resolve to `report`

#### Scenario: Unrecognized value
- **WHEN** `PI_DASHBOARD_CSP` is set to a value other than `off`, `report`, or `enforce`
- **THEN** the mode SHALL resolve to `report`

#### Scenario: Explicit enforce
- **WHEN** `PI_DASHBOARD_CSP` is set to `enforce`
- **THEN** the mode SHALL resolve to `enforce`

#### Scenario: Explicit off
- **WHEN** `PI_DASHBOARD_CSP` is set to `off`
- **THEN** the mode SHALL resolve to `off`

### Requirement: Mode-dependent header emission

The server SHALL emit, in `report` mode, two report-only policies: the `baseline` policy (the current policy, with `'unsafe-inline'` and `'unsafe-eval'` in `script-src`) and the `strict` policy (nonce-based `script-src`). In `enforce` mode it SHALL emit the `strict` policy as an enforcing header and SHALL NOT emit the `baseline` policy as a report-only header; it MAY additionally emit a `Content-Security-Policy-Report-Only` header that carries only report-only directives owned by other requirements (for example Trusted Types) and the report destination for them. In `off` mode it SHALL emit no baseline CSP header. Every emitted header carrying the `baseline` or `strict` policy SHALL name the CSP report endpoint for its own policy label as its violation destination, except in Vite dev mode (see "Strict policy is not emitted in Vite dev mode"). A route-level per-response policy that a route sets itself (the `/api/file/raw` active-content sandbox policy, a `ctx.serveApp` mount policy) is not the baseline CSP: the mode SHALL NOT add, remove or rewrite it, and the absence clauses below apply to the baseline header only. The Trusted Types directive is governed by its own mode (see "Independent Trusted Types mode"); a header emitted only to carry that directive is not the baseline CSP and does not violate the absence clauses below. The Trusted Types directive keeps its existing topology: when its mode equals the CSP mode it is appended to the header of that mode (the `baseline` Report-Only header in `report`, the strict enforcing header in `enforce`) and reports to that header's own label; when the modes differ, a header of the other kind carries it alone and SHALL name the CSP report endpoint labelled `trusted-types` as its violation destination.

#### Scenario: Report mode emits report-only header
- **WHEN** the mode is `report`
- **AND** the server responds to a request for one of its own paths
- **THEN** the response SHALL include a `Content-Security-Policy-Report-Only` header carrying the `baseline` policy
- **AND** the response SHALL include a `Content-Security-Policy-Report-Only` header carrying the `strict` policy
- **AND** the response SHALL NOT include a `Content-Security-Policy` header carrying the baseline directives, unless the route set a per-response policy itself

#### Scenario: Enforce mode emits enforcing header
- **WHEN** the mode is `enforce`
- **AND** the server responds to a request for one of its own paths
- **THEN** the response SHALL include a `Content-Security-Policy` header carrying the `strict` policy
- **AND** the response SHALL NOT include a `Content-Security-Policy-Report-Only` header carrying the `baseline` policy

#### Scenario: Enforce mode may carry other requirements' report-only directives
- **GIVEN** another requirement defines a directive that is report-only by design
- **WHEN** the mode is `enforce`
- **THEN** the response MAY include a `Content-Security-Policy-Report-Only` header carrying only those directives and their report destination
- **AND** the `strict` policy SHALL remain the only enforcing baseline policy

#### Scenario: Every emitted header reports to the sink for its label
- **WHEN** the mode is `report` or `enforce` and the server is not proxying Vite dev
- **THEN** the header carrying the `baseline` policy SHALL direct violation reports to the sink path labelled `baseline`
- **AND** the header carrying the `strict` policy SHALL direct violation reports to the sink path labelled `strict`

#### Scenario: Matching modes append the Trusted Types directive
- **WHEN** the Trusted Types mode and the CSP mode are both `report`
- **THEN** the Trusted Types directive SHALL be appended to the `baseline` Report-Only header, not to the `strict` one
- **WHEN** both are `enforce`
- **THEN** it SHALL be appended to the strict enforcing header
- **AND** in both cases no separate Trusted Types-only header SHALL be emitted

#### Scenario: Trusted Types header reports to its own label
- **WHEN** the Trusted Types mode differs from the CSP mode and a header carries only the Trusted Types directive
- **THEN** that header SHALL direct violation reports to the sink path labelled `trusted-types`
- **AND** its presence SHALL NOT depend on the CSP mode

#### Scenario: Off mode emits no header
- **WHEN** the mode is `off`
- **AND** the Trusted Types mode is `off`
- **THEN** the server SHALL register no CSP hook
- **AND** no baseline CSP header SHALL be added to any response

#### Scenario: Route-level policy is independent of the mode
- **GIVEN** a route sets its own per-response `Content-Security-Policy`
- **WHEN** the mode is `off`, `report` or `enforce`
- **THEN** the response carries that route's `Content-Security-Policy` value unchanged

### Requirement: Baseline policy directives

The baseline CSP header value SHALL contain the baseline directives that restrict script execution, framing, object embedding, and base URI while permitting same-origin resources plus the specific inline-style/worker/websocket allowances the dashboard requires. The `strict` policy and the `baseline` policy SHALL differ only in `script-src`. A route-level per-response policy is not bound by this directive set. `frame-src` admits same-origin and `https:` frames so editor-pane web tabs can embed external pages that permit it, plus the live-preview capability origins the dashboard itself mints, built at response time from the page request's `Host`: `http://*.localhost:<HostPort>` only while `liveServer.previewOrigins.enabled` is true (the port is the page's own `Host` port, never `:*`, so an `ssh -L` forward on any local port still works because the preview uses the same port); `http://*.<a-b-c-d>.<ipDnsSuffix>:<HostPort>` only while `liveServer.previewOrigins.ipDnsSuffix` is configured and the page was requested with an IP-literal `Host` (`<a-b-c-d>` is that IP, dashed); `http://*.<wildcard.suffix>[:<port>]` only while `liveServer.previewOrigins.wildcard.scheme` is `http`; and `http://<HostIP>:*` only while tier 3 is available (`liveServer.previewOrigins.portPool` is configured, or the built-in default pool applies) and the page was requested with a non-loopback IPv4-literal `Host`. The tier-3 entry keeps `:*` because an explicit list of up to 100 pool ports would bloat every response (user-confirmed); CSP has no port ranges. Every other source, including the bare scheme sources `http:`, `data:` and `blob:`, and the bare wildcard `*`, stays blocked; no wildcard host-source is emitted for a configured wildcard domain beyond what `https:` already covers and the `wildcard.scheme: http` entry above. `<HostPort>` is the `Host` port, else the accepting socket's port, omitted when it is the scheme default (80 for http); the same rule applies to the localhost and ipDns entries, and a `wildcard.port` equal to the scheme default is omitted. When the page `Host` is an IPv6 literal (`[::1]`) no tier 1-4 source is emitted, because CSP has no IPv6 host-source form; `frame-src` never carries an IPv6 entry.

#### Scenario: Loopback IP Host emits no pool source
- **WHEN** the dashboard page is requested with `Host: 127.0.0.1:8000` and the default pool applies
- **THEN** `frame-src` SHALL NOT contain `http://127.0.0.1:*`

#### Scenario: Default pool is framed on the page's own IP
- **WHEN** no `portPool` is configured and the dashboard page is requested with `Host: 192.168.1.5:8000`
- **THEN** `frame-src` SHALL contain `http://192.168.1.5:*`

#### Scenario: Policy directive set
- **WHEN** the server emits the strict policy
- **THEN** the header value SHALL contain `default-src 'self'`
- **AND** on an HTML document it SHALL contain a `script-src` of `'self'` plus `'wasm-unsafe-eval'`, a per-response `'nonce-…'` source and no other script source
- **AND** it SHALL contain `style-src 'self' 'unsafe-inline'`
- **AND** it SHALL contain `img-src 'self' data: blob:`
- **AND** it SHALL contain `font-src 'self' data:`
- **AND** it SHALL contain `worker-src 'self' blob:`
- **AND** it SHALL contain `connect-src 'self' ws: wss:`
- **AND** it SHALL contain a `frame-src` beginning with `'self' https:` and followed only by the live-preview capability sources named above
- **AND** it SHALL contain `object-src 'none'`
- **AND** it SHALL contain `base-uri 'self'`
- **AND** it SHALL contain `frame-ancestors 'self'`

#### Scenario: Current policy directive set
- **WHEN** the server emits the `baseline` policy in `report` mode
- **THEN** it SHALL contain `script-src 'self' 'unsafe-inline' 'unsafe-eval'`
- **AND** every other baseline directive SHALL match the `strict` policy

#### Scenario: Non-https frame sources stay blocked
- **WHEN** the server emits either policy
- **THEN** `frame-src` SHALL NOT contain the bare scheme sources `http:`, `data:` or `blob:`, nor a bare `*` source
- **AND** every `http:` entry SHALL be a host-source of the forms `http://*.localhost:<HostPort>`, `http://*.<a-b-c-d>.<ipDnsSuffix>:<HostPort>`, `http://*.<wildcard.suffix>[:<port>]` (only while `wildcard.scheme` is `http`), or `http://<HostIP>:*`

#### Scenario: Localhost preview origins are framed on the page's own port
- **WHEN** `liveServer.previewOrigins.enabled` is true and the dashboard page is requested with `Host: localhost:9000`
- **THEN** `frame-src` SHALL contain `http://*.localhost:9000` and SHALL NOT contain `http://*.localhost:*`

#### Scenario: No localhost preview source when previews are disabled
- **WHEN** `liveServer.previewOrigins.enabled` is `false`
- **THEN** `frame-src` SHALL NOT contain any `http://*.localhost` entry

#### Scenario: IP-DNS-suffix origins are framed on the page's own IP when configured
- **WHEN** `liveServer.previewOrigins.ipDnsSuffix` is `sslip.io` and the dashboard page is requested with `Host: 192.168.1.5:8000`
- **THEN** `frame-src` SHALL contain `http://*.192-168-1-5.sslip.io:8000` and SHALL NOT contain `http://*.sslip.io:*`
- **WHEN** `liveServer.previewOrigins.ipDnsSuffix` is not configured, or the page is requested with a hostname `Host`
- **THEN** `frame-src` SHALL NOT contain any `<a-b-c-d>.<suffix>` entry

#### Scenario: Plain-http wildcard domain is framed only while its scheme is http
- **WHEN** `liveServer.previewOrigins.wildcard.suffix` is `preview.test`, `wildcard.scheme` is `http`, and `wildcard.port` is `8000`
- **THEN** `frame-src` SHALL contain `http://*.preview.test:8000`
- **WHEN** `wildcard.scheme` is `https` or unset
- **THEN** `frame-src` SHALL NOT contain any `http://*.<wildcard.suffix>` entry (`https:` already covers it)

#### Scenario: Pool origins are framed on the page's own IP when tier 3 is configured
- **WHEN** `liveServer.previewOrigins.portPool` is `8100-8199` and the dashboard page is requested with `Host: 192.168.1.5:8000`
- **THEN** `frame-src` SHALL contain `http://192.168.1.5:*`
- **AND** it SHALL NOT contain any other IP's host-source and no bare `http:` or `*`

#### Scenario: Host without a port uses the accepting socket's port
- **WHEN** the dashboard page is requested with `Host: localhost` on a socket accepting on port 9000 and `ipDnsSuffix` is `sslip.io`
- **THEN** `frame-src` SHALL contain `http://*.localhost:9000`
- **WHEN** the page is requested with `Host: 192.168.1.5` on a socket accepting on port 80
- **THEN** `frame-src` SHALL contain `http://*.192-168-1-5.sslip.io` with no port and SHALL NOT contain `:80`
- **WHEN** `wildcard` is `{ suffix: "preview.test", scheme: "http", port: 80 }`
- **THEN** `frame-src` SHALL contain `http://*.preview.test` with no port

#### Scenario: IPv6 literal Host emits no preview sources
- **GIVEN** `portPool` `8100-8199` and `ipDnsSuffix` `sslip.io` are configured
- **WHEN** the dashboard page is requested with `Host: [::1]:8000`
- **THEN** `frame-src` SHALL equal `'self' https:` with no `http://` entry and no `[`
- **AND** `frame-ancestors` SHALL be `'self'`

#### Scenario: No pool source without tier 3 or an IP Host
- **WHEN** `portPool` is `"off"` or invalid, or the page is requested with a hostname Host such as `dash.example.com`
- **THEN** `frame-src` SHALL NOT contain any `http://<IP>:*` entry

### Requirement: Own responses only, skip proxied prefixes

The server SHALL apply the CSP header only to its own responses and SHALL skip any request whose URL begins with a proxied/sandboxed prefix (`/live/`, `/preview/`) so that the proxied target's own policy is preserved. Responses under these prefixes are governed by their route-level policy, not by the dashboard page policy.

#### Scenario: Header applied to dashboard's own path
- **WHEN** the mode is `report` or `enforce`
- **AND** a request URL does not begin with a skipped prefix
- **THEN** the CSP header SHALL be added to the response

#### Scenario: Proxied prefix skipped
- **WHEN** a request URL begins with `/live/`
- **THEN** the server SHALL NOT add any CSP header to the response
- **AND** the payload SHALL be returned unchanged

#### Scenario: Preview prefix skipped
- **WHEN** a request URL begins with `/preview/`
- **THEN** the server SHALL NOT add the dashboard page CSP header to the response
- **AND** the payload SHALL be returned unchanged apart from the route-level live-preview policy

#### Scenario: Existing header preserved
- **WHEN** the response already has the CSP header set for the active mode
- **THEN** the server SHALL NOT overwrite the existing header value

### Requirement: Runtime plugin loading fits the baseline policy

Runtime plugin client loading SHALL work under the strict policy in `enforce` mode, without relaxing the strict policy's directives. The inline import map carries the per-response script nonce. Plugin modules, stylesheets and host shims load from same-origin URLs, which `'self'` covers. Runtime plugin loading SHALL NOT add `blob:`, `data:`, `'unsafe-inline'` or `'unsafe-eval'` to `script-src`.

#### Scenario: Enforce mode renders a runtime claim
- **WHEN** `PI_DASHBOARD_CSP=enforce` and a trusted runtime plugin's claim renders
- **THEN** the claim SHALL render and its styles SHALL apply with zero CSP violations

#### Scenario: Blob import stays blocked
- **WHEN** code attempts `import(URL.createObjectURL(blob))` under `enforce`
- **THEN** the browser SHALL block it, and the baseline policy SHALL NOT be relaxed to allow it

### Requirement: Tightening script-src keeps the import map working

If the baseline replaces `'unsafe-inline'` in `script-src` with nonces or hashes, the same change SHALL stamp the nonce on (or include the hash of) the server-injected import-map tag.

#### Scenario: Nonce-based policy
- **WHEN** the baseline policy switches to a per-response script nonce
- **THEN** the import-map `<script type="importmap">` in every served `index.html` SHALL carry that nonce, and runtime claims SHALL still render under `enforce`

### Requirement: Independent Trusted Types mode
The server SHALL resolve a Trusted Types mode of `off`, `report`, or `enforce` from, in order of precedence:
1. the `PI_DASHBOARD_TRUSTED_TYPES` environment variable;
2. the dashboard config key `security.trustedTypes`;
3. a default.

A source whose value is absent or whitespace-only is not set. The first set source decides. A string value that, trimmed and case-insensitively, equals `off`, `report` or `enforce` resolves to that mode. Any other set value (another string, a number, an object) SHALL resolve to `report`. Every set source with such a value SHALL log one startup warning naming the source without echoing the value, including a source that does not decide. When no source is set, the mode SHALL resolve to `off` if the baseline CSP mode is `off`, and to `report` otherwise. The Trusted Types mode SHALL NOT change the baseline CSP mode, and SHALL NOT remove or alter any directive required by "Baseline policy directives"; it may only add `require-trusted-types-for 'script'`. A development-server page and every dashboard document SHALL state the same mode the server resolves for the same environment and config.

#### Scenario: Default follows an enabled baseline
- **WHEN** neither `PI_DASHBOARD_TRUSTED_TYPES` nor `security.trustedTypes` is set and `PI_DASHBOARD_CSP` is unset, `report` or `enforce`
- **THEN** the Trusted Types mode resolves to `report`

#### Scenario: Default follows a disabled baseline
- **WHEN** neither `PI_DASHBOARD_TRUSTED_TYPES` nor `security.trustedTypes` is set and `PI_DASHBOARD_CSP` is `off`
- **THEN** the Trusted Types mode resolves to `off`

#### Scenario: Existing enforce users are not escalated
- **WHEN** `PI_DASHBOARD_CSP=enforce` and neither environment nor config sets the Trusted Types mode, or either sets it to `report`
- **THEN** Trusted Types is reported, not enforced

#### Scenario: Explicit enforce
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES=enforce`
- **THEN** the Trusted Types mode resolves to `enforce` whatever the baseline mode

#### Scenario: Explicit off disables Trusted Types
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES=off` and `PI_DASHBOARD_CSP` is `enforce`
- **THEN** the Trusted Types mode resolves to `off`

#### Scenario: Config sets the mode
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES` is unset and `security.trustedTypes` is `report`
- **THEN** the Trusted Types mode resolves to `report`

#### Scenario: Environment beats config
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES=enforce` and `security.trustedTypes` is `off`
- **THEN** the Trusted Types mode resolves to `enforce`

#### Scenario: Recognized value with different case or whitespace
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES` is ` Report ` (with surrounding spaces)
- **THEN** the Trusted Types mode resolves to `report` and no warning is logged

#### Scenario: Mistyped rollback still relaxes
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES` is `reprot`
- **THEN** the Trusted Types mode resolves to `report`
- **AND** exactly one startup warning names the environment variable as the source, without the value

#### Scenario: Shadowed config typo is still warned
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES` is `enforce` and `security.trustedTypes` is `enforced`
- **THEN** the Trusted Types mode resolves to `enforce`
- **AND** exactly one startup warning names the config key as the source

#### Scenario: Non-string config value cannot crash startup
- **WHEN** `security.trustedTypes` is the number `5` or an object and no environment value is set
- **THEN** the server starts, the Trusted Types mode resolves to `report`, and one startup warning names the config key

#### Scenario: Empty value counts as unset
- **WHEN** `PI_DASHBOARD_TRUSTED_TYPES` is the empty string and `security.trustedTypes` is not set
- **THEN** the Trusted Types mode resolves to the default (`report`, or `off` when the baseline CSP mode is `off`)

#### Scenario: Document states the resolved mode
- **WHEN** the dashboard document is served under each resolved Trusted Types mode
- **THEN** the document's stated mode equals the resolved mode
- **AND** under `enforce` an enforcing policy on that document contains `require-trusted-types-for 'script'`, whether as a header of its own (baseline `report`) or appended to the strict enforcing header (baseline `enforce`)
- **AND** under `report` only report-only policies carry the directive

#### Scenario: Development server states the same mode
- **WHEN** the dashboard runs against the development server with neither environment nor config setting the mode and `PI_DASHBOARD_CSP` unset
- **THEN** the served page states the Trusted Types mode `report`
- **AND** with `PI_DASHBOARD_CSP=off` and no Trusted Types setting it states `off`
- **AND** with `security.trustedTypes` set to `enforce` it states `enforce`

### Requirement: Trusted Types directive emission
In `report` mode the server SHALL deliver `require-trusted-types-for 'script'` through a report-only policy, and in `enforce` mode through an enforcing policy. It SHALL appear only in headers the baseline hook itself adds, never inside a route-level policy, and the served document SHALL state the active mode. In `off` mode, and under skipped proxied prefixes, no response carries it.

#### Scenario: Report with report baseline
- **WHEN** the baseline mode is `report` and the Trusted Types mode is `report`
- **THEN** the dashboard document's report-only policy contains `require-trusted-types-for 'script'`
- **AND** no enforcing policy contains it

#### Scenario: Report with enforce baseline
- **WHEN** the baseline mode is `enforce` and the Trusted Types mode is `report`
- **THEN** the enforcing baseline policy does not contain the directive
- **AND** a report-only policy containing only the directive is present

#### Scenario: Enforce
- **WHEN** the Trusted Types mode is `enforce`
- **THEN** an enforcing policy on the dashboard document contains `require-trusted-types-for 'script'`

#### Scenario: Route-level enforcing policy untouched
- **GIVEN** a plugin app mount sets its own enforcing `Content-Security-Policy`
- **WHEN** the Trusted Types mode is `enforce`
- **THEN** the mount's policy value is unchanged and carries no added directive

#### Scenario: Document states the mode
- **WHEN** the dashboard document is served with the Trusted Types mode `report`
- **THEN** the document tells the client that the mode is `report`

#### Scenario: Proxied prefix untouched
- **WHEN** a request URL begins with `/live/`
- **THEN** the response carries no Trusted Types directive from the dashboard

### Requirement: Strict policy uses a per-response script nonce
The `strict` policy SHALL allow inline script only through a fresh, unpredictable nonce generated per HTML response, and SHALL NOT contain `'unsafe-inline'` or `'unsafe-eval'` in `script-src`. It SHALL contain `'wasm-unsafe-eval'`, which permits compiling WebAssembly and nothing else. The inline import map SHALL carry that response's nonce. Server-rendered pages (the passkey pages) SHALL contain no inline script: their script SHALL be served as static same-origin assets covered by `'self'`.

#### Scenario: Nonce differs per response
- **WHEN** the server serves the dashboard `index.html` twice
- **THEN** the two `script-src` nonces SHALL differ
- **AND** each response's inline import map SHALL carry that response's nonce

#### Scenario: Passkey pages need no inline script
- **WHEN** the server serves a passkey page under `enforce`
- **THEN** the page SHALL contain no inline `<script>` body
- **AND** its script SHALL load from a same-origin static asset
- **AND** the page SHALL work with zero CSP violations

#### Scenario: Non-HTML response carries the strict header without a nonce
- **WHEN** the server serves a non-HTML response (such as a JSON or asset response) with the strict policy
- **THEN** the header SHALL be present, its `script-src` SHALL be `'self' 'wasm-unsafe-eval'` with no nonce source, and no nonce SHALL be generated

#### Scenario: Inline script without the nonce is blocked
- **WHEN** the mode is `enforce` and a page contains an inline script lacking the nonce
- **THEN** the browser SHALL block it

#### Scenario: WebAssembly compiles, eval does not
- **WHEN** the mode is `enforce` and a dashboard page or its same-origin worker compiles a WebAssembly module, and the page calls `eval("1")`
- **THEN** the module SHALL compile and the `eval` call SHALL be blocked

### Requirement: Strict policy is not emitted in Vite dev mode
While the server proxies the Vite development server, it SHALL NOT emit the `strict` policy at all, in any mode, neither report-only nor enforcing, so the dev toolchain's inline preamble keeps working. In that state any `baseline` header SHALL carry no report destination, so dev traffic never feeds the violation counters. Production mode SHALL be unaffected.

#### Scenario: Dev mode emits no strict header
- **WHEN** the server runs with `--dev` proxying Vite and the mode is `report` or `enforce`
- **THEN** no response SHALL carry the `strict` policy in any header

#### Scenario: Dev mode never feeds the counter
- **WHEN** the server runs with `--dev` proxying Vite
- **THEN** no emitted CSP header SHALL name a `/__pi/csp-report/` destination for the `baseline` or `strict` policy

#### Scenario: Production mode emits strict
- **WHEN** the server runs in production mode and the mode is `enforce`
- **THEN** responses SHALL carry the `strict` policy in an enforcing header

### Requirement: Dev mode is decided per response
Vite dev handling SHALL be decided per response: only a response actually proxied to Vite is a dev response. In `enforce` mode a dev response SHALL carry the `baseline` policy, with its legacy dev `script-src`, as an enforcing header. No dev response header, including one carrying the Trusted Types directive, SHALL name a report destination.

#### Scenario: Server-owned response in a dev run is not a dev response
- **WHEN** the server runs with `--dev` and answers a request from its own handler rather than Vite
- **THEN** that response SHALL carry the normal mode-dependent headers

#### Scenario: Dev response in enforce mode
- **WHEN** the mode is `enforce` and a response is proxied to Vite
- **THEN** it SHALL carry the `baseline` policy as an enforcing `Content-Security-Policy` header and no `strict` policy

#### Scenario: Dev response with Trusted Types names no destination
- **WHEN** the Trusted Types mode is `report` or `enforce` and a response is proxied to Vite
- **THEN** no header on it SHALL carry a `report-uri`, `report-to` or `/__pi/csp-report/` destination

### Requirement: Baseline CSP violation report sink
The server SHALL expose `POST /__pi/csp-report/:policy` (`:policy` = `baseline`, `strict` or `trusted-types`) accepting `application/csp-report` and `application/reports+json`. It SHALL need no session credential (reachable from signed-out pages, including under OAuth), apply host admission, answer `204` with an empty body on acceptance, and never reflect the report.

#### Scenario: Legacy report accepted
- **WHEN** a browser POSTs an `application/csp-report` body to `/__pi/csp-report/strict`
- **THEN** the server SHALL respond `204` with no body

#### Scenario: Reporting API report accepted
- **WHEN** a browser POSTs an `application/reports+json` body to `/__pi/csp-report/baseline`
- **THEN** the server SHALL respond `204` with no body

#### Scenario: Sink needs no session credential
- **WHEN** a report arrives without any session or device credential from a host admitted by host admission
- **THEN** the server SHALL accept it as above

#### Scenario: Signed-out page reports reach the sink under OAuth
- **WHEN** OAuth authentication is enabled and the login or a passkey page, loaded with no session, emits a violation report
- **THEN** the report SHALL be accepted, not redirected to `/auth/login` or refused `401`

#### Scenario: Unknown policy label refused
- **WHEN** a POST targets `/__pi/csp-report/other` (any label outside `baseline`, `strict` and `trusted-types`)
- **THEN** the server SHALL respond `404` and SHALL NOT count the report

### Requirement: Baseline CSP report sink request handling
The sink SHALL answer a non-POST method with 405 and `Allow: POST`, and a body that is empty, malformed, not a CSP report or content-encoded (such as gzip) with 400, uncounted. An `application/reports+json` array SHALL count each element. A report's directive is its `effective-directive` or `effectiveDirective`, else the first token of `violated-directive`, lowercased. Refusals apply in the order 404, 429, 415, 413.

#### Scenario: Non-POST method refused
- **WHEN** a request that passes the auth gate uses a method other than POST on a sink path
- **THEN** the server SHALL respond `405` with `Allow: POST`

#### Scenario: Unusable body refused
- **WHEN** a POST body is empty, malformed JSON, valid JSON that is not a CSP report, or carries a `Content-Encoding` such as gzip
- **THEN** the server SHALL respond `400` and SHALL NOT count it

#### Scenario: Reporting API batch counts each element
- **WHEN** an `application/reports+json` array of three reports is accepted
- **THEN** three counter increments SHALL be recorded and the limiter SHALL charge one token for the POST

#### Scenario: Directive key selection
- **WHEN** a report carries `effective-directive`, `effectiveDirective` or only `violated-directive: "Script-Src-Elem 'self'"`
- **THEN** the counted directive SHALL be the effective-directive value, else the lowercased first token of `violated-directive`

#### Scenario: Refusal precedence
- **WHEN** a request would fail several checks
- **THEN** unknown label (404) SHALL win over rate limit (429), which SHALL win over content type (415), which SHALL win over size (413)
- **AND** every request that reaches the limiter SHALL consume one token, including those then refused 415 or 413

### Requirement: Baseline CSP report sink slow-body deadline
The sink SHALL stop reading a request body 5 seconds after it starts and respond `408`. The report SHALL NOT be counted and the `dropped` counter SHALL increase by one.

#### Scenario: Slow body times out
- **WHEN** a POST body is sent so slowly that it is incomplete after 5 seconds
- **THEN** the server SHALL respond `408`, SHALL NOT count the report, and the `dropped` counter SHALL increase by one

### Requirement: Baseline CSP report sink resource limits
The sink SHALL enforce an 8 KiB body cap by counting the bytes it reads and aborting at the cap, chunked bodies included, independent of `Content-Length`, the framework body limit and parser registration order. It SHALL apply a per-socket-peer token-bucket limit (capacity 20, refilled at 1 token per second, i.e. 60 reports per minute) that exempts no peer, and refuse any other content type with `415`.

#### Scenario: Oversized body refused
- **WHEN** a POST body exceeds 8 KiB
- **THEN** the server SHALL respond `413` and SHALL NOT count the report as a violation
- **AND** the `dropped` counter SHALL increase by one

#### Scenario: Chunked oversize body refused
- **WHEN** a POST sends a `Transfer-Encoding: chunked` body with no `Content-Length` that exceeds 8 KiB
- **THEN** the server SHALL stop reading at the cap, respond `413` and SHALL NOT count the report
- **AND** the `dropped` counter SHALL increase by one

#### Scenario: Understated Content-Length does not bypass the cap
- **WHEN** a POST declares a `Content-Length` under 8 KiB but sends more than 8 KiB
- **THEN** the server SHALL respond `413` and SHALL NOT count the report

#### Scenario: Size cap does not depend on registration order
- **WHEN** the live-preview CSP sink, which keeps its own 64 KiB cap, is registered before or after this sink
- **THEN** this sink SHALL still refuse bodies over 8 KiB with `413`
- **AND** the live-preview sink SHALL still accept bodies up to its own cap

#### Scenario: Other content type refused
- **WHEN** a POST carries any other content type
- **THEN** the server SHALL respond `415` and SHALL NOT count the report

#### Scenario: Flood is rate limited
- **WHEN** one socket peer sends more than 60 reports in a minute, or more than 20 in a burst
- **THEN** the excess SHALL receive `429` and SHALL NOT be counted as violations
- **AND** the `dropped` counter SHALL increase by one for each refused report

#### Scenario: Bucket refills at one token per second
- **WHEN** one peer has used all 20 tokens and waits 5 seconds
- **THEN** about 5 further reports SHALL be accepted before `429`

#### Scenario: Loopback peers are rate limited too
- **WHEN** reports arrive over a tunnel, so the socket peer is loopback, faster than the rate limit
- **THEN** the excess SHALL receive `429`

#### Scenario: Limit is per socket peer
- **WHEN** one peer exhausts its limit
- **THEN** a different socket peer's reports SHALL still be accepted

#### Scenario: Input is never reflected
- **WHEN** a report contains markup or an attacker-chosen string
- **THEN** no response body or header SHALL contain any part of it

### Requirement: Violation counter is observable and persistent
The server SHALL count accepted reports by policy label (`baseline`/`strict`/`trusted-types`) and violated directive, persisting counts and a `since` timestamp across restarts. Unrecognized directives SHALL count under `other`; Trusted Types violations under their own `require-trusted-types-for` bucket, never toward the strict `script-src*` measure. A `dropped` counter SHALL count reports refused by the rate limit or size cap. The server SHALL also persist, in the same counter file, a Trusted Types shadow block with exactly the fixed keys `would-block-script`, `would-block-script-url`, `would-alter-html`, `would-throw-html`, `not-evaluated` and `shadow-error`, plus its own shadow `since`. The block is fed only by the known keys of the shadow aggregate of accepted client violation reports. Shadow counts SHALL NOT enter any `policy × directive` counter or the strict `script-src*` measure. Whenever the shadow block starts from zero for any reason other than the operator reset, which includes a new store, a counter file without the block, and a malformed block, the shadow `since` SHALL be set to that moment and the other counters and the core `since` SHALL be kept.

#### Scenario: Report increments the matching counter
- **WHEN** a `strict`-labelled report for `script-src-elem` is accepted
- **THEN** the counter for policy `strict`, directive `script-src-elem` SHALL increase by one

#### Scenario: Unknown directive is bucketed
- **WHEN** a report names a directive outside the CSP directive set
- **THEN** it SHALL be counted under `other`
- **AND** no new counter key SHALL be created from the report text

#### Scenario: Trusted Types violations have their own bucket
- **WHEN** an accepted report names the violated directive `require-trusted-types-for`
- **THEN** it SHALL increase the `require-trusted-types-for` counter
- **AND** no `script-src*` counter SHALL change
- **AND** the strict `script-src*` measure, the sum of the `strict` counters whose directive begins `script-src`, SHALL NOT include it

#### Scenario: Refused reports are counted as dropped
- **WHEN** a report is refused by the rate limit or the size cap
- **THEN** the `dropped` counter SHALL increase by one and no directive counter SHALL change

#### Scenario: Shadow aggregate increments the shadow block
- **WHEN** an accepted client violation report carries the shadow aggregate `would-block-script-url: 2`
- **THEN** the persisted shadow counter `would-block-script-url` SHALL increase by 2
- **AND** no `policy × directive` counter, including `other`, SHALL change

#### Scenario: Per-source shadow entries are not persisted
- **WHEN** an accepted client violation report carries an entry with directive `trusted-types-shadow` but no shadow aggregate
- **THEN** no persisted counter SHALL change
- **AND** no new persisted key SHALL be created from the report text

#### Scenario: Refused client report changes no shadow counter
- **WHEN** a client violation report carrying a shadow aggregate is refused by the rate limit, the size cap or the schema
- **THEN** no persisted shadow counter SHALL change

#### Scenario: Counter survives a restart
- **GIVEN** the counters, including `dropped` and the shadow block, are non-zero
- **WHEN** the server restarts
- **THEN** the counters SHALL retain their values and the same `since` and shadow `since` timestamps
- **AND** the persisted counter file SHALL be readable only by the server's user

#### Scenario: Counter file without a shadow block
- **WHEN** the server starts with a counter file that has no shadow block, either written before the block existed or rewritten by an older server version
- **THEN** the existing counters and `since` SHALL be kept
- **AND** every shadow counter SHALL start at zero and the shadow `since` SHALL be the start time

#### Scenario: Unknown shadow key in the file is ignored
- **WHEN** the server starts with a counter file whose shadow block carries, besides valid known keys, a key that is not a shadow outcome name
- **THEN** the known shadow counters and the shadow `since` SHALL be loaded unchanged and the unknown key SHALL be dropped

#### Scenario: Malformed shadow block degrades alone
- **WHEN** the server starts with a counter file whose core counters are valid but whose shadow block is not an object or carries a known key with a malformed count
- **THEN** the core counters, `dropped` and `since` SHALL be kept and the file SHALL NOT be treated as corrupt
- **AND** every shadow counter SHALL start at zero, the shadow `since` SHALL be the start time, and one warning SHALL be logged

#### Scenario: Forged reports only delay enforcement
- **WHEN** a client forges reports to inflate the counters
- **THEN** only the counter values SHALL change
- **AND** no server behavior, including the enforcement mode, SHALL change as a result

### Requirement: Violation counter degrades safely
A counter-file write failure SHALL NOT change the sink's `204`; counting SHALL continue in memory with one warning. A counter file whose core counters are corrupt at boot SHALL be moved to `csp-reports.json.corrupt` and counting SHALL start at zero with a new `since`. A malformed Trusted Types shadow block alone SHALL NOT make the file corrupt; only the shadow block restarts, with a new shadow `since`. When counters cannot be read for the health report, `cspReports` SHALL be omitted.

#### Scenario: Write failure keeps counting
- **WHEN** persisting the counters fails
- **THEN** reports SHALL still be answered `204` and counted in memory, and one warning SHALL be logged

#### Scenario: Corrupt file at boot
- **WHEN** the counter file is unparseable at server start
- **THEN** it SHALL be moved to `csp-reports.json.corrupt`, counters SHALL start at zero with a new `since`, and the server SHALL start normally

#### Scenario: Malformed shadow block is not file corruption
- **WHEN** the counter file's core counters are valid and only its shadow block is malformed at server start
- **THEN** the file SHALL NOT be moved to `csp-reports.json.corrupt`
- **AND** the core counters and `since` SHALL be kept, and the shadow counters SHALL start at zero with a new shadow `since`

#### Scenario: Read failure omits the health block
- **WHEN** the counters cannot be read while serving `GET /api/health`
- **THEN** the response SHALL omit `cspReports` and SHALL NOT fail

### Requirement: Violation counters are flushed promptly
Counter changes SHALL be written to the counter file within 5 seconds of the change, and on graceful shutdown.

#### Scenario: Graceful shutdown flushes
- **WHEN** a report is counted and the server shuts down gracefully before the debounce elapses
- **THEN** the next start SHALL show that count

### Requirement: Violation counters reset only by explicit operator action
The counters, including `dropped` and the Trusted Types shadow block, SHALL reset only by `POST /api/csp-reports/reset`, which requires the `operate` tier and is entered in the route→tier map, or by deleting the counter file while the server is stopped. Both set a new `since`. The reset SHALL NOT touch the in-memory client counters served by the existing `/api/csp-violations` routes. No restart, upgrade or other event SHALL reset them.

#### Scenario: Reset route zeroes the counters
- **WHEN** an `operate`-tier caller posts to `/api/csp-reports/reset`
- **THEN** all counters, including `dropped` and every shadow counter, SHALL return to zero and both `since` and the shadow `since` SHALL become the reset time

#### Scenario: Reset response shape
- **WHEN** an `operate`-tier caller posts to `/api/csp-reports/reset`
- **THEN** the response SHALL be `200` with body `{"success":true,"since":"<ISO-8601>"}`

#### Scenario: Lower tier cannot reset
- **WHEN** a device bearer with tier `observe` or `control` posts to `/api/csp-reports/reset`
- **THEN** the server SHALL respond 403 with `scope="operate"` and the counters SHALL be unchanged

#### Scenario: Deleting the file while stopped resets
- **WHEN** the counter file is deleted while the server is stopped and the server then starts
- **THEN** all counters SHALL start at zero with a new `since`

#### Scenario: Restart or upgrade does not reset
- **WHEN** the server restarts or is upgraded with the counter file present
- **THEN** the counters and `since` SHALL be unchanged

### Requirement: Violation counters appear in the health report only when disclosure is permitted
`GET /api/health` SHALL include an optional `cspReports` block carrying the per-policy, per-directive counts, `dropped` and `since`, present only when the access-posture disclosure predicate (`canDiscloseAccessPosture`) passes for the caller. The block SHALL always carry `ttShadow` with the shadow `since` and the six Trusted Types shadow counts, zeros included, as plain numbers. For any other caller the block SHALL be omitted and the health response SHALL otherwise be unchanged. The block carries counts only, never report content.

#### Scenario: Disclosure-permitted caller sees the block
- **WHEN** a caller for whom access-posture disclosure is permitted requests `GET /api/health`
- **THEN** the response SHALL include `cspReports` with the counts, `dropped` and `since`

#### Scenario: Block shape carries counts only
- **WHEN** the block is present
- **THEN** it SHALL be `{ since, dropped, counts: { <policy>: { <directive>: n } }, ttShadow: { since, "would-block-script": n, "would-block-script-url": n, "would-alter-html": n, "would-throw-html": n, "not-evaluated": n, "shadow-error": n } }` with both `since` values ISO-8601 timestamps and no URL, path, timestamp per shadow key or report content

#### Scenario: Zero shadow counts are reported, not omitted
- **WHEN** every shadow counter is zero, including right after a reset
- **THEN** the `cspReports` block SHALL carry `ttShadow` with its `since` and all six counts set to 0

#### Scenario: Other callers get the block omitted
- **WHEN** a caller for whom access-posture disclosure is not permitted requests `GET /api/health`
- **THEN** the response SHALL contain no `cspReports` field and no count
- **AND** the request SHALL NOT be refused on that account

#### Scenario: Predicate ignores strict mode
- **WHEN** `requireLocalProof` is enabled and a bare loopback caller requests `GET /api/health`
- **THEN** the `cspReports` block SHALL follow the same decision as the existing access-posture disclosure

### Requirement: Trusted Types mode is configurable through the config API
The config key `security.trustedTypes` SHALL be writable through `PUT /api/config`. A write SHALL keep every other `security` key. A write of `null` SHALL remove the stored Trusted Types value. A write that changes the stored Trusted Types value, including its removal, SHALL report that a restart is required; a write that repeats the stored value, or removes an absent one, SHALL NOT.

#### Scenario: Changed value requires a restart
- **WHEN** `security.trustedTypes` is unset and `PUT /api/config` sends `{"security":{"trustedTypes":"report"}}`
- **THEN** the config file holds `security.trustedTypes: "report"` and the response reports `restartRequired: true`
- **AND** after a restart the served document states the mode `report`

#### Scenario: Repeated value requires no restart
- **WHEN** `security.trustedTypes` is `report` and `PUT /api/config` sends `{"security":{"trustedTypes":"report"}}`
- **THEN** the response does not report a restart as required on account of the Trusted Types mode

#### Scenario: Null removes the stored value
- **WHEN** `security.trustedTypes` is `report` and `PUT /api/config` sends `{"security":{"trustedTypes":null}}`
- **THEN** the config file has no `security.trustedTypes` key and the response reports `restartRequired: true`
- **AND** the same write when the key is already absent reports no restart on its account

#### Scenario: Sibling security keys survive
- **GIVEN** the config file holds another key under `security`
- **WHEN** `PUT /api/config` sends `{"security":{"trustedTypes":"off"}}`
- **THEN** the other `security` key is unchanged

### Requirement: Config API reports an environment override
`GET /api/config` SHALL include a computed `trustedTypesEnvOverride` field: the recognized `PI_DASHBOARD_TRUSTED_TYPES` value, or `null`. The field SHALL never be written to the config file.

#### Scenario: Environment override is reported, never stored
- **WHEN** the server runs with `PI_DASHBOARD_TRUSTED_TYPES=report` and a client sends back a `GET /api/config` body unchanged with `PUT /api/config`
- **THEN** the `GET` response carried `trustedTypesEnvOverride: "report"`
- **AND** the config file contains no `trustedTypesEnvOverride` key

### Requirement: Report destinations are deliverable on plain http

Every CSP report destination emitted for the `baseline`, `strict` and `trusted-types` labels SHALL be a `report-uri` directive naming `/__pi/csp-report/<label>`. Emitted policies SHALL NOT carry `report-to`, and the server SHALL NOT emit a `Reporting-Endpoints` header for them. A browser violation on a plain-`http` install SHALL reach the sink without any rewriting of the headers.

#### Scenario: Report mode headers name report-uri only
- **GIVEN** the response is not proxied to Vite
- **WHEN** the mode is `report`
- **AND** the server responds to `/`
- **THEN** each `Content-Security-Policy-Report-Only` header SHALL contain `report-uri /__pi/csp-report/<label>` for its own label
- **AND** no CSP header SHALL contain a `report-to` directive
- **AND** the response SHALL NOT include a `Reporting-Endpoints` header

#### Scenario: Trusted Types-only header names report-uri only
- **GIVEN** the Trusted Types mode differs from the CSP mode
- **AND** the response is not proxied to Vite
- **WHEN** the server responds to `/`
- **THEN** the header carrying the Trusted Types directive alone SHALL contain `report-uri /__pi/csp-report/trusted-types`
- **AND** it SHALL NOT contain a `report-to` directive

#### Scenario: A real browser violation reaches the counter unmodified
- **GIVEN** a plain-`http` server in `report` mode serving its production client (not proxied to Vite)
- **WHEN** Chromium loads `/` with the server's headers unmodified and an inline script is inserted
- **THEN** the `strict` label's `script-src-elem` count in `/api/health` `cspReports` SHALL increase within 15 seconds

### Requirement: Preview prefix carries no dashboard Trusted Types directive
A response whose request URL begins with `/preview/` SHALL carry no Trusted Types directive from the dashboard, matching the `/live/` rule, because the preview's own route-level policy (and the previewed server's own policy) governs it.

#### Scenario: Preview prefix untouched
- **WHEN** a request URL begins with `/preview/`
- **THEN** the response carries no Trusted Types directive from the dashboard
