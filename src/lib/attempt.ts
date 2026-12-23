import { unstable_rethrow } from "next/navigation";

/** Runs an action called from the browser and answers `failed` when it throws, so the screen around it stays. */
export async function attempt<T>(run: () => Promise<T>, failed: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // redirect() and notFound() travel as errors and must reach Next.
    unstable_rethrow(error);
    return failed;
  }
}
