import localFont from "next/font/local";

// The fonts ship with the package (lib/fonts/, the Latin subsets), not from Google Fonts at
// build time: a build must work offline, and give the same site every time.
export const geist = localFont({
  src: "./fonts/geist-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
});

export const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
  display: "swap",
});
