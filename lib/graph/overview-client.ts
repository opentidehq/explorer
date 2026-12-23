import {
  overviewLayout,
  type OverviewInput,
  type OverviewPlaces,
} from "@/lib/graph/overview-layout";
import { idle } from "@/lib/explorer/idle";

function inWorker(input: OverviewInput): Promise<OverviewPlaces> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./overview.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    worker.onmessage = ({ data }: MessageEvent<OverviewPlaces>) => {
      resolve(data);
      worker.terminate();
    };
    worker.onerror = (event) => {
      reject(new Error(event.message || "The layout worker failed"));
      worker.terminate();
    };
    worker.postMessage(input);
  });
}

/**
 * The drawing of the library, worked out in a worker of its own. Where there is none, or a
 * browser refuses it, the page works it out itself once it has nothing better to do.
 */
export async function layOut(input: OverviewInput): Promise<OverviewPlaces> {
  if (typeof Worker === "function") {
    try {
      return await inWorker(input);
    } catch {
      // Below.
    }
  }
  await idle();
  return overviewLayout(input);
}
