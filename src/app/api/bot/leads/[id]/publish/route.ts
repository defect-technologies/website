import { botRoute, readBody } from "@/server/bots/http";
import { PublishBody, publishChanges } from "@/server/bots/sites";

export const POST = botRoute(async ({ key, params, request }) => publishChanges(key, params.id, await readBody(request, PublishBody)));
