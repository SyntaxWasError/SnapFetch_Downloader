import { AlertCircle, Info } from "lucide-react";

interface StatusBannerProps {
  variant: "error" | "info";
  message: string;
  id?: string;
}

export function StatusBanner({ variant, message, id }: StatusBannerProps) {
  const Icon = variant === "error" ? AlertCircle : Info;
  return (
    <div id={id} role={variant === "error" ? "alert" : "status"} className={"status-banner " + variant}>
      <Icon size={17} aria-hidden="true" />
      <p>{message}</p>
    </div>
  );
}
