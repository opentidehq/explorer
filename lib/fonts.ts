import localFont from "next/font/local";

// The fonts ship with the package (lib/fonts/, the Latin subsets), not from Google Fonts at
// build time: a build must work offline, and give the same site every time.
//
// Names must not collide with Tailwind's `--font-sans` / `--font-mono` theme variables: both
// land on <html>, and the theme value would self-reference into an invalid cycle.
export const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

export const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
  display: "swap",
});
