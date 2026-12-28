import * as React from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "destructive" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white hover:bg-accent-dark border border-transparent disabled:opacity-50",
  secondary:
    "bg-white text-jacarta-700 border border-jacarta-100 hover:border-accent hover:text-accent dark:bg-jacarta-700 dark:text-white dark:border-jacarta-600 dark:hover:border-accent-light dark:hover:text-accent-light disabled:opacity-50",
  destructive:
    "bg-white text-red-700 border border-red-300 hover:bg-red-700 hover:text-white dark:bg-jacarta-800 dark:text-red-300 dark:border-red-400/50 dark:hover:bg-red-700 dark:hover:text-white disabled:opacity-50",
  ghost:
    "bg-transparent text-jacarta-700 border border-transparent hover:bg-jacarta-50 dark:text-white dark:hover:bg-jacarta-700 disabled:opacity-50",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-sm",
  md: "px-5 py-2.5 text-sm",
  lg: "px-8 py-3 text-base",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      type = "button",
      ...props
    },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 dark:focus-visible:ring-offset-jacarta-900 disabled:cursor-not-allowed",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    />
  )
);

Button.displayName = "Button";
