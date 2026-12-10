/**
 * The design-system gallery is a development and visual-QA route. It carries
 * no user data, but it must never be reachable in a production deployment
 * (FND-04 follow-up owned by FND-07).
 */
export function isDesignSystemEnabled(environment = process.env.NODE_ENV): boolean {
  return environment !== "production";
}
