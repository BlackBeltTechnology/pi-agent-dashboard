## 1. Permission

- [x] 1.1 `newsletterFiling` in `configSchema.json`; `mayFileNewsletters` + tests (other automation, global scope, other folder, ordinary session, missing config → false)
- [x] 1.2 Lane `gmail/unattended`, hub-local-only; `LeaseClient.mayFileNewsletters` treats every failure as no

## 2. Limits

- [x] 2.1 `checkFilter`: label shape, full addresses, own domain, `List-Unsubscribe`, guarded history, subject guard added + tests
- [x] 2.2 `checkMessages`: covered by a live filter, unstarred, unguarded subject, whole batch refused + tests
- [x] 2.3 Wire into `gmail_filter_create` and `gmail_modify`; test that all other writes still ask

## 3. Verify and document

- [x] 3.1 Real runs through the scheduled automation: filters created and mail moved without a prompt, mixed senders refused
- [x] 3.2 README, `AGENTS.md` rows, `docs/gmail-plugin.md`, `docs/security/tool-call-guards.md`
