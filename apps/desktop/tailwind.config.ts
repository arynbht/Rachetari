import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./src/renderer/index.html", "./src/renderer/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        border: "rgb(var(--border) / <alpha-value>)",
        input: "rgb(var(--input) / <alpha-value>)",
        ring: "rgb(var(--ring) / <alpha-value>)",
        quiet: "rgb(var(--quiet) / <alpha-value>)",
        need: {
          DEFAULT: "rgb(var(--need) / <alpha-value>)",
          tint: "rgb(var(--need-tint) / <alpha-value>)",
          strong: "rgb(var(--need-strong) / <alpha-value>)",
        },
        run: {
          DEFAULT: "rgb(var(--run) / <alpha-value>)",
          tint: "rgb(var(--run-tint) / <alpha-value>)",
          strong: "rgb(var(--run-strong) / <alpha-value>)",
        },
        ok: {
          DEFAULT: "rgb(var(--ok) / <alpha-value>)",
          tint: "rgb(var(--ok-tint) / <alpha-value>)",
          strong: "rgb(var(--ok-strong) / <alpha-value>)",
        },
        next: {
          tint: "rgb(var(--next-tint) / <alpha-value>)",
          strong: "rgb(var(--next-strong) / <alpha-value>)",
        },
        bad: {
          DEFAULT: "rgb(var(--bad) / <alpha-value>)",
          tint: "rgb(var(--bad-tint) / <alpha-value>)",
        },
        background: "rgb(var(--background) / <alpha-value>)",
        foreground: "rgb(var(--foreground) / <alpha-value>)",
        primary: {
          DEFAULT: "rgb(var(--primary) / <alpha-value>)",
          foreground: "rgb(var(--primary-foreground) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "rgb(var(--secondary) / <alpha-value>)",
          foreground: "rgb(var(--secondary-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "rgb(var(--muted) / <alpha-value>)",
          foreground: "rgb(var(--muted-foreground) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "rgb(var(--accent) / <alpha-value>)",
          foreground: "rgb(var(--accent-foreground) / <alpha-value>)",
        },
        destructive: {
          DEFAULT: "rgb(var(--destructive) / <alpha-value>)",
          foreground: "rgb(var(--destructive-foreground) / <alpha-value>)",
        },
        card: {
          DEFAULT: "rgb(var(--card) / <alpha-value>)",
          foreground: "rgb(var(--card-foreground) / <alpha-value>)",
        },
      },
      fontFamily: { sans: ["Figtree", "system-ui", "sans-serif"] },
      borderRadius: { xl: "16px", lg: "11px", md: "9px", sm: "6px" },
      transitionTimingFunction: { out: "cubic-bezier(0.23, 1, 0.32, 1)" },
    },
  },
  plugins: [animate],
} satisfies Config;
