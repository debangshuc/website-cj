import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const webRoot = process.cwd();
const srcRoot = path.join(webRoot, "src");
const tokensFile = path.join(srcRoot, "styles", "tokens.css");

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(fullPath);
    }
    return /\.(css|ts|tsx)$/.test(entry.name) ? [fullPath] : [];
  });
}

describe("scaffold policy", () => {
  it("keeps literal colours inside the token file only", () => {
    const violations = listSourceFiles(srcRoot)
      .filter((file) => file !== tokensFile)
      .flatMap((file) => {
        const relative = path.relative(webRoot, file);
        return readFileSync(file, "utf8")
          .split(/\r?\n/)
          .map((line, index) => ({ line, number: index + 1 }))
          .filter(({ line }) => /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/i.test(line))
          .map(({ line, number }) => `${relative}:${number} ${line.trim()}`);
      });

    expect(violations).toEqual([]);
  });

  it("defines the core design tokens from the design system spec", () => {
    const tokens = readFileSync(tokensFile, "utf8");
    const requiredTokens = [
      "--bg",
      "--bg-subtle",
      "--surface",
      "--surface-raised",
      "--surface-sunken",
      "--ink",
      "--ink-muted",
      "--ink-subtle",
      "--border",
      "--border-strong",
      "--sage-600",
      "--sage-700",
      "--ochre-600",
      "--terracotta-600",
      "--slate-600",
      "--radius-sm",
      "--radius-md",
      "--radius-lg",
      "--radius-xl",
      "--shadow-1",
      "--shadow-raised-sm",
      "--shadow-raised",
      "--shadow-sunken",
      "--shadow-modal",
      "--shadow-focus",
    ];

    for (const token of requiredTokens) {
      expect(tokens, `missing ${token}`).toContain(`${token}:`);
    }
  });

  it("does not use the brand pink in application chrome", () => {
    const appShellRoot = path.join(srcRoot, "components", "app-shell");
    const pinkPattern = new RegExp(`brand-pink|#${"f3008c"}`, "i");
    const violations = listSourceFiles(appShellRoot).flatMap((file) => {
      const relative = path.relative(webRoot, file);
      return readFileSync(file, "utf8")
        .split(/\r?\n/)
        .map((line, index) => ({ line, number: index + 1 }))
        .filter(({ line }) => pinkPattern.test(line))
        .map(({ line, number }) => `${relative}:${number} ${line.trim()}`);
    });

    expect(violations).toEqual([]);
  });

  it("documents public environment variables only", () => {
    const example = readFileSync(path.join(webRoot, ".env.example"), "utf8");
    const entries = example
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));

    expect(entries.length).toBeGreaterThan(0);

    for (const entry of entries) {
      const [key, value] = entry.split("=");
      expect(key).toMatch(/^NEXT_PUBLIC_[A-Z0-9_]+$/);
      expect(value?.trim().length).toBeGreaterThan(0);
    }

    expect(example.toLowerCase()).not.toContain("service_role");
  });
});
