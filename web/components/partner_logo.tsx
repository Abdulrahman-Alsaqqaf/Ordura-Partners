import partnerALogo from "../../partners/partner_a/logo.svg";
import partnerBLogo from "../../partners/partner_b/logo.svg";
import type { PartnerBrandKey } from "../../shared/brands";

const PARTNER_LOGO_BY_KEY: Readonly<Record<PartnerBrandKey, string>> = {
  partner_a: partnerALogo,
  partner_b: partnerBLogo,
};

interface PartnerLogoProps {
  readonly brandKey: PartnerBrandKey;
  readonly alt: string;
}

export function PartnerLogo({ brandKey, alt }: PartnerLogoProps) {
  return (
    <img
      src={PARTNER_LOGO_BY_KEY[brandKey]}
      alt={alt}
      data-partner-logo={brandKey}
      className="h-11 w-11 shrink-0 rounded-xl shadow-inner"
    />
  );
}
