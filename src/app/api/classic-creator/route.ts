import { handleClassicCreatorRouteRequest } from "@/lib/classic-migration";
import { getClassicCreatorCollectionsForAddress } from "@/lib/server/classic-creators";
import { readBoundedRequestText } from "@/lib/server/http-body";
import { checkRateLimit } from "@/lib/server/rate-limit";

const MAX_REQUEST_BYTES = 512;

export async function POST(request: Request): Promise<Response> {
  return handleClassicCreatorRouteRequest({
    request,
    maxRequestBytes: MAX_REQUEST_BYTES,
    checkLimit: () => checkRateLimit("classic:lookup"),
    readBody: readBoundedRequestText,
    lookupCollections: (address) =>
      getClassicCreatorCollectionsForAddress(address),
  });
}
