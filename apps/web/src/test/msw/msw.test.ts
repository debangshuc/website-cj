import { describe, expect, it } from "vitest";
import { PING_URL } from "./handlers";

describe("MSW test server", () => {
  it("intercepts requests with a registered handler", async () => {
    const response = await fetch(PING_URL);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok" });
  });
});
