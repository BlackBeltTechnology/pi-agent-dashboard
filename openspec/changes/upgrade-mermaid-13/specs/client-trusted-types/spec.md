## MODIFIED Requirements

### Requirement: Diagram output is unchanged under enforcement
With Trusted Types enforced, every supported Mermaid diagram type SHALL render pixel-identical to its rendering without Trusted Types, within the run-to-run variance of the same diagram rendered twice without Trusted Types.

#### Scenario: Flowchart keeps accent colorization
- **WHEN** a flowchart with multi-line labels, a subgraph, and author `classDef` colors renders under enforcement
- **THEN** default nodes keep their theme accent tint and author colors are unchanged

#### Scenario: No silent degradation path
- **WHEN** a sanitized preview profile cannot reach parity with its no-Trusted-Types rendering
- **THEN** the sink is not switched to an unsanitized wrap, and the mismatch fails the visual check

#### Scenario: Diagram type matrix
- **WHEN** flowchart, sequence, class, state, ER, gantt, pie, mindmap, journey, gitGraph, timeline, quadrant, and xychart diagrams render under enforcement
- **THEN** each matches its no-Trusted-Types baseline
