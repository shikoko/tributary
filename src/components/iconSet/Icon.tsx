// The frame every icon is drawn in: 16 by 16, in the words' colour, sized on whole screen pixels.
import { type CSSProperties, type SVGProps } from "react";

export type IconProps = SVGProps<SVGSVGElement> & { size?: number };

// Its size is also --icon-size, for placing it on whole screen pixels beside words
// (see buttons.css).
export function Icon({ size = 16, children, style, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
      style={{ "--icon-size": `${size}px`, ...style } as CSSProperties}
    >
      {children}
    </svg>
  );
}
