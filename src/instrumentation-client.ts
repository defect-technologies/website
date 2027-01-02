import { followNavigation, startAnalytics } from "@/lib/analytics";
import { watchForErrors } from "@/lib/browserErrors";

startAnalytics();
watchForErrors();

export const onRouterTransitionStart = followNavigation;
