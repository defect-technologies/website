import type { Instrumentation } from "next";

/** Keeps an error that a customer's request threw, so the laptop can fix it (src/server/errors). */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { keepServerError } = await import("./server/errors/serverErrors");
  await keepServerError(error, { path: request.path, route: context.routePath, cookies: [request.headers.cookie ?? ""].flat().join("; ") });
};
