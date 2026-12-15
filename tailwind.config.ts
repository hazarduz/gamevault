import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "rgb(var(--gv-ink) / <alpha-value>)",
          soft: "rgb(var(--gv-ink-soft) / <alpha-value>)",
          softer: "rgb(var(--gv-ink-softer) / <alpha-value>)",
          line: "rgb(var(--gv-ink-line) / <alpha-value>)",
        },
        parchment: "rgb(var(--gv-parchment) / <alpha-value>)",
        mute: "rgb(var(--gv-mute) / <alpha-value>)",
        amber: {
          DEFAULT: "rgb(var(--gv-amber) / <alpha-value>)",
          bright: "rgb(var(--gv-amber-bright) / <alpha-value>)",
          dim: "rgb(var(--gv-amber-dim) / <alpha-value>)",
        },
        teal: {
          DEFAULT: "rgb(var(--gv-teal) / <alpha-value>)",
        },
      },
      fontFamily: {
        display: ["var(--font-display)", "sans-serif"],
        body: ["var(--font-body)", "sans-serif"],
      },
      borderRadius: {
        card: "12px",
      },
      boxShadow: {
        card: "0 1px 2px rgb(0 0 0 / 0.16), 0 8px 24px -12px rgb(0 0 0 / 0.35)",
        "card-hover": "0 4px 12px rgb(0 0 0 / 0.22), 0 16px 32px -12px rgb(0 0 0 / 0.45)",
      },
    },
  },
  plugins: [],
};

export default config;
