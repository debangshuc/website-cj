import type { ImgHTMLAttributes } from "react";

type ImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string | { src: string };
  priority?: boolean;
  fill?: boolean;
};

/** Test double: renders the alt/src/geometry that assertions need. */
export default function Image({ src, alt, className, width, height }: ImageProps) {
  const resolved = typeof src === "string" ? src : src.src;

  return (
    // eslint-disable-next-line @next/next/no-img-element -- deliberate test double for next/image
    <img alt={alt} className={className} height={height} src={resolved} width={width} />
  );
}
