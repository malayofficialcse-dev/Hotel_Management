import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "rgb(var(--color-ink) / <alpha-value>)",
        muted: "rgb(var(--color-muted) / <alpha-value>)",
        forest: "rgb(var(--color-forest) / <alpha-value>)",
        mint: "rgb(var(--color-mint) / <alpha-value>)",
        line: "rgb(var(--color-line) / <alpha-value>)",
        mist: "rgb(var(--color-mist) / <alpha-value>)",
        sky: "rgb(var(--color-sky) / <alpha-value>)",
        butter: "rgb(var(--color-butter) / <alpha-value>)",
        blush: "rgb(var(--color-blush) / <alpha-value>)",
        lilac: "rgb(var(--color-lilac) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["Inter", "Arial", "sans-serif"],
      },
      borderRadius: {
        card: "4px",
      },
      boxShadow: {
        soft: "0 2px 8px rgba(38, 50, 56, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
