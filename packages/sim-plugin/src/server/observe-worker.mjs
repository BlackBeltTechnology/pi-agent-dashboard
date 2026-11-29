// Plugin-side worker bootstrap: the observation worker lives in sim-extension
// (`./observe-worker` export) so `pi-sim observe` and the plugin share one entry
// (test-plan E34). See change: add-self-improvement-memory.
import "@blackbelt-technology/pi-dashboard-sim-extension/observe-worker";
