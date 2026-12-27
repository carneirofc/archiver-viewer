import { Icon, type IconName } from "./Icon";

interface ToolButtonProps {
  readonly icon: IconName;
  readonly name: string;
  readonly text?: string;
  readonly isPressed?: boolean;
  readonly isUnavailable?: boolean;
  readonly opensDialog?: boolean;
  readonly tipAbove?: boolean;
  readonly onClick: () => void;
}

export function ToolButton({
  icon,
  name,
  text = name,
  isPressed,
  isUnavailable = false,
  opensDialog = false,
  tipAbove = false,
  onClick,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      className={tipAbove ? "button tip tip-above" : "button tip"}
      aria-label={name}
      aria-pressed={isPressed}
      aria-disabled={isUnavailable || undefined}
      aria-haspopup={opensDialog ? "dialog" : undefined}
      onClick={isUnavailable ? undefined : onClick}
    >
      <Icon name={icon} />
      <span className="wide-only">{text}</span>
    </button>
  );
}
