import { describe, expect, it } from "vitest";
import { createQueryClient } from "./query";

describe("createQueryClient", () => {
  it("sets the scaffold defaults without fetching anything", () => {
    const client = createQueryClient();
    const queries = client.getDefaultOptions().queries;

    expect(queries?.staleTime).toBe(30_000);
    expect(queries?.gcTime).toBe(5 * 60_000);
    expect(queries?.retry).toBe(1);
    expect(queries?.refetchOnWindowFocus).toBe(false);

    client.clear();
  });
});
