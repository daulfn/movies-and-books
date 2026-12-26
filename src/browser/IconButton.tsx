import type { ComponentProps } from "react";
import { Icon, type IconName } from "./Icon.tsx";

interface Props extends Omit<ComponentProps<"button">, "children"> {
  icon: IconName;
  /** Shows when I hover over the button or reach it with the keyboard. Screen readers say it too. */
  name: string;
  /** What screen readers say, if the name alone isn't clear without seeing the card. */
  fullName?: string;
}

/** A button with only a picture on it. */
export function IconButton({ icon, name, fullName = name, className = "", ...others }: Props) {
  return (
    <button type="button" {...others} className={`icon-button ${className}`} aria-label={fullName} data-tip={name}>
      <Icon name={icon} />
    </button>
  );
}
