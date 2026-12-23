import {
  overviewLayout,
  type OverviewInput,
} from "@/lib/graph/overview-layout";

/** Works out one drawing of the library off the page's thread, then ends (overview-client.ts). */
self.onmessage = ({ data }: MessageEvent<OverviewInput>) => {
  const places = overviewLayout(data);
  self.postMessage(places);
};
