import { followNavigation, startAnalytics } from "@/lib/analytics";

startAnalytics();

export const onRouterTransitionStart = followNavigation;
