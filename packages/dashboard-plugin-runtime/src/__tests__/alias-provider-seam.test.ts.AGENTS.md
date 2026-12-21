# alias-provider-seam.test.ts — index

Server alias seam: A13/B1 (one provider per prefix, refusal log names both, same-plugin reload), B2 (seed once), B7 (plugin `provide("model.aliases")` cannot overwrite the host facade), no-provider facade, A16 (defaults by purpose via bus probe + facade; `namingModelRefs` override; config bytes unchanged). See change: extract-roles-from-core (tasks 2.13, 2.15, 2.17-2.19).
