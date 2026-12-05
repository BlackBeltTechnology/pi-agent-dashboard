# __tests__/announce-release-workflow-contract.test.ts — index

`announce-release.yml` (#X17): trigger exactly `workflow_dispatch` w/ required `tag`; job `permissions` exactly `{contents: read}`; no cache, no `continue-on-error`; no `${{ inputs. / github.event.inputs. / secrets. }}` in `run:`; runs `node scripts/announce-release.mjs`. Mutations each caught. See change: release-pipeline-followups-0-12.
