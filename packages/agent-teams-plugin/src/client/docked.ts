/**
 * The one lazy module of the docked team surfaces (panel, chip, TEAM card section, member
 * drill-down, live chat tab). They show up together in a team session, so they load as one
 * chunk; five separate claim chunks would each cost a filename in the client's cold entry.
 * See change: agent-teams-docked-panel.
 */
export { MemberDrillDownClaim } from "./MemberDrillDown.js";
export { TeamCardSection } from "./TeamCardSection.js";
export { TeamChatTab } from "./TeamChatTab.js";
export { TeamChipClaim } from "./TeamChip.js";
export { TeamPanelClaim } from "./TeamPanel.js";
