import { http, HttpResponse } from "msw";

/**
 * MSW handlers used by tests only. Product endpoints are added as their
 * tickets land; this one handler proves the request interception is wired.
 */
export const PING_URL = "https://api.retro-chibi.test/v1/ping";

export const handlers = [http.get(PING_URL, () => HttpResponse.json({ status: "ok" }))];
