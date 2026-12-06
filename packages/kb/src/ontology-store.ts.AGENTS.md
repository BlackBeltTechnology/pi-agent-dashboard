# ontology-store.ts — index

Project-side persistence: `ontology.json` + `review-queue.jsonl`. `readOntologyForEdit`, `writeOntologyCas` (compare-and-swap on raw content, temp + rename), `enqueueUnknown` (one line per CURIE, citing files accumulated), `dequeue`, `readQueue`, `guessKind` (`kb:Widget` type / `schema:isPartOf` predicate), `queuePathOf`. See change: add-kb-semantic-annotation-plane.
