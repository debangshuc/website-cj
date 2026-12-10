import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/*
 * tailwind-merge does not know the custom `text-*` font-size utilities, so it
 * treats `text-body`/`text-helper` as colours and drops `text-white`. Register
 * the design-system sizes explicitly to keep colour and size independent.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display",
            "h1",
            "h2",
            "h3",
            "body",
            "body-strong",
            "small",
            "caption",
            "helper",
            "metric",
            "metric-sm",
            "dialog-title",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
