import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    // Kept directly under theme (not extend) so .container caps at 1202px at 1920px (D4)
    screens: {
      sm: "575px",
      md: "768px",
      lg: "1025px",
      xl: "1202px",
    },
    container: {
      center: true,
      padding: "1rem",
    },
    extend: {
      fontFamily: {
        display: ['"CalSans-SemiBold"', "sans-serif"],
        body: ['"DM Sans"', "sans-serif"],
        mono: [
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace",
        ],
      },
      colors: {
        accent: "#7444FF",
        "accent-dark": "#6336E4",
        "accent-light": "#9E7CFF",
        "accent-lighter": "#B9A0FF",
        "light-base": "#F5F8FA",
        green: {
          DEFAULT: "#10b981",
          50: "#ECFDF5",
          100: "#D1FAE5",
          300: "#6EE7B7",
          400: "#34D399",
          500: "#10B981",
          600: "#059669",
          700: "#047857",
        },
        orange: {
          DEFAULT: "#FEB240",
          100: "#FFEDD5",
          300: "#FDBA74",
          400: "#FB923C",
          500: "#F97316",
          600: "#EA580C",
        },
        "orange-bright": "#FA6D1E",
        red: {
          DEFAULT: "#EF4444",
          50: "#FEF2F2",
          100: "#FEE2E2",
          200: "#FECACA",
          300: "#FCA5A5",
          400: "#F87171",
          500: "#EF4444",
          600: "#DC2626",
          700: "#B91C1C",
        },
        blue: "#428AF8",
        jacarta: {
          base: "#5A5D79",
          50: "#F4F4F6",
          100: "#E7E8EC",
          200: "#C4C5CF",
          300: "#A1A2B3",
          400: "#6B6E88",
          500: "#5A5D79",
          600: "#363A5D",
          700: "#131740",
          800: "#101436",
          900: "#0D102D",
        },
        highlightBg: "#FFF59D",
        highlightText: "#1E293B",
      },
      boxShadow: {
        none: "none",
        sm: "0px 1px 2px 0px rgba(13, 16, 45, 0.1)",
        base: "0px 1px 2px -1px rgba(13, 16, 45, 0.1), 0px 2px 4px 0px rgba(13, 16, 45, 0.1)",
        md: "0px 2px 4px -2px rgba(13, 16, 45, 0.1), 0px 4px 6px -1px rgba(13, 16, 45, 0.1)",
        lg: "0px 4px 6px -4px rgba(13, 16, 45, 0.1), 0px 10px 15px -3px rgba(13, 16, 45, 0.1)",
        xl: "0px 8px 10px -6px rgba(13, 16, 45, 0.1), 0px 20px 25px -5px rgba(13, 16, 45, 0.1)",
        "2xl":
          "0px 25px 50px -12px rgba(13, 16, 45, 0.1), 0px 12px 24px 0px rgba(13, 16, 45, 0.1)",
        "accent-volume":
          "5px 5px 10px rgba(108, 106, 213, 0.25), inset 2px 2px 6px #A78DF0, inset -5px -5px 10px #6336E4",
        "white-volume":
          "5px 5px 10px rgba(108, 106, 212, 0.25), inset 2px 2px 6px #EEF1F9, inset -5px -5px 10px #DFE3EF",
      },
      fontSize: {
        xxs: ["0.625rem", { lineHeight: "normal" }],
        xs: ["0.75rem", { lineHeight: "normal" }],
        "2xs": ["0.8125rem", { lineHeight: "normal" }],
        sm: ["0.875rem", { lineHeight: "normal" }],
        base: ["1rem", { lineHeight: "normal" }],
        md: ["1.125rem", { lineHeight: "normal" }],
        lg: ["1.25rem", { lineHeight: "1.5" }],
        xl: ["1.5rem", { lineHeight: "normal" }],
        "2xl": ["1.75rem", { lineHeight: "normal" }],
        "3xl": ["2rem", { lineHeight: "normal" }],
        "4xl": ["2.25rem", { lineHeight: "normal" }],
        "5xl": ["2.5rem", { lineHeight: "normal" }],
        "6xl": ["3.5rem", { lineHeight: "normal" }],
        "7xl": ["4.25rem", { lineHeight: "normal" }],
      },
      borderRadius: {
        "2lg": "0.625rem",
        "2.5xl": "1.25rem",
      },
      transitionProperty: {
        height: "height",
        width: "width",
      },
    },
  },
};

export default config;
