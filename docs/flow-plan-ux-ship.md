# plan / ux-loop / ship-it flow

```mermaid
flowchart TD
    A[Idea / request] --> B{UI change?}

    subgraph PLAN["plan-proposal (base branch, main session)"]
        P1[Check coherence vs archive and specs] --> P2[Scaffold change: proposal, design, specs, tasks]
        P2 --> P3[doubt-driven-review, up to 3 cycles]
        P3 --> P4[scenario-design: test-plan.md]
        P4 --> P5[Fold automated scenarios into tasks.md]
        P5 --> P6[Commit, STOP at isolation boundary]
    end

    subgraph UX["ux-loop (frontend-mockup-loop-dashboard)"]
        U1[Ground: cite design rules] --> U2[Contract: ui-contract and theme tokens]
        U2 --> U3[Mockup: live components on mock site]
        U3 --> U4[Test: score and contrast gates]
        U4 -->|fail| U5[Fix] --> U3
        U4 -->|pass| U6[User approves]
        U6 --> U7[Learn: fold into spec deltas]
    end

    subgraph SHIP["ship-it (isolated worktree os/change)"]
        S1[implement-it: worktree and new session] --> S2[openspec-apply: TDD tasks]
        S2 --> S3[Test gate, enforcers, CodeQL ratchet]
        S3 --> S4[Local isolated review]
        S4 -->|findings| S2
        S4 -->|non-converging| BL[SHIP_IT_BLOCKED.md]
        S4 -->|clean| S5[ship-change: integrate base, verify, archive and sync]
        S5 --> S6[PR, CI, optional remote review]
        S6 --> S7[Merge and cleanup]
    end

    B -->|yes| UX
    B -->|no| PLAN
    UX --> PLAN
    P6 --> S1
    BL -->|replan-after-ship-it-handback| PLAN
    SB[ship-batch: runs N ship-its in parallel] -.-> SHIP
```
