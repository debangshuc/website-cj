/** @type {import("prettier").Config} */
const config = {
  semi: true,
  singleQuote: false,
  trailingComma: "all",
  printWidth: 100,
  plugins: ["prettier-plugin-tailwindcss"],
  tailwindStylesheet: "./src/app/globals.css",
  // Windows checkouts materialise CRLF; keep the check meaningful without
  // rewriting every pre-existing file just to run it.
  endOfLine: "auto",
};

export default config;
