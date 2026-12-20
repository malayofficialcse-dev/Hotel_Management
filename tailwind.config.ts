import type { Config } from "tailwindcss";
import daisyui from "daisyui";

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
  plugins: [daisyui],
  daisyui: {
    themes: [
      {
        light: {
          "color-scheme": "light",
          primary: "#486958",
          "primary-content": "#ffffff",
          secondary: "#dcebe3",
          "secondary-content": "#173f35",
          accent: "#c29a54",
          "accent-content": "#202923",
          neutral: "#202923",
          "neutral-content": "#f6f7f3",
          "base-100": "#ffffff",
          "base-200": "#f6f7f3",
          "base-300": "#e3e9e4",
          "base-content": "#202923",
          info: "#3b82f6",
          success: "#22a06b",
          warning: "#c29a54",
          error: "#dc5252",
          "--rounded-box": "0.75rem",
          "--rounded-btn": "0.5rem",
          "--rounded-badge": "1.9rem",
        },
      },
      {
        dark: {
          "color-scheme": "dark",
          primary: "#91b6a1",
          "primary-content": "#102d27",
          secondary: "#263d33",
          "secondary-content": "#e4f5ec",
          accent: "#d5b779",
          "accent-content": "#202923",
          neutral: "#dce5df",
          "neutral-content": "#18221d",
          "base-100": "#17201b",
          "base-200": "#202b25",
          "base-300": "#304038",
          "base-content": "#e8eee9",
          info: "#74a9f5",
          success: "#55c78e",
          warning: "#e4bd66",
          error: "#f27c7c",
          "--rounded-box": "0.75rem",
          "--rounded-btn": "0.5rem",
          "--rounded-badge": "1.9rem",
        },
      },
    ],
    logs: false,
  },
};

export default config;
