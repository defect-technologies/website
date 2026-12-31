/**
 * Who covers whom on a founder page. The laptop sidebar holds the search results, so it sits over the page's sticky
 * headings (z-10), and under the review studio that fills the screen.
 */
export const SIDEBAR_LAYER = "lg:z-15";
export const STUDIO_LAYER = "z-20";

/** The word on a business that just moved floats over a view that fills the screen, under that view's own top bar. */
const FLOATS_ON_PHONE =
  "max-lg:group-has-data-fills-phone/main:fixed max-lg:group-has-data-fills-phone/main:inset-x-3 max-lg:group-has-data-fills-phone/main:top-[calc(max(0.75rem,env(safe-area-inset-top))+9.75rem)] max-lg:group-has-data-fills-phone/main:z-30 max-lg:group-has-data-fills-phone/main:shadow-lifted";
const FLOATS_ANYWHERE =
  "group-has-data-fills-screen/main:fixed group-has-data-fills-screen/main:inset-x-3 group-has-data-fills-screen/main:top-[calc(max(0.75rem,env(safe-area-inset-top))+6.75rem)] group-has-data-fills-screen/main:z-30 group-has-data-fills-screen/main:mx-auto group-has-data-fills-screen/main:max-w-2xl group-has-data-fills-screen/main:shadow-lifted";
export const MOVED_LAYER = `${FLOATS_ON_PHONE} ${FLOATS_ANYWHERE}`;
