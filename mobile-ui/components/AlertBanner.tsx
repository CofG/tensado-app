import React from "react";

export type AlertVariant = "error" | "warning" | "success" | "info";

interface AlertBannerProps {
  variant?: AlertVariant;
  title?: string;
  children: React.ReactNode;
  className?: string;
}

const VARIANT_STYLES: Record<AlertVariant, string> = {
  error: "bg-[#FEE2E2] border-[#EF4444] text-[#991B1B]",
  warning: "bg-[#FEF3C7] border-[#F59E0B] text-[#92400E]",
  success: "bg-[#DCFCE7] border-[#22C55E] text-[#166534]",
  info: "bg-[#DBEAFE] border-[#3B82F6] text-[#1E40AF]",
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = "info",
  title,
  children,
  className = "",
}) => {
  return (
    <div
      role={variant === "error" || variant === "warning" ? "alert" : "status"}
      className={`w-full max-w-full min-w-0 p-3 rounded-xl border text-xs font-mono leading-relaxed font-semibold break-words box-border ${VARIANT_STYLES[variant]} ${className}`}
    >
      {title && <p className="font-sans font-extrabold text-xs mb-1">{title}</p>}
      <div>{children}</div>
    </div>
  );
};

export default AlertBanner;
