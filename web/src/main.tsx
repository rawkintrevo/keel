import { opaquePortalEnvironment, restorePortalStorage } from "./portal-environment";

// Preferences are also read at module scope; restore before evaluating the app graph.
if (opaquePortalEnvironment) void restorePortalStorage(window).then(() => import("./main-app"));
else void import("./main-app");
