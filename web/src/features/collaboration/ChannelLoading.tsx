import { useLocalization } from "../../localization";
import "./ChannelLoading.css";

// The three open circles of the small OrgMap symbol, animated independently.
export function ChannelLoading() {
  const { locale } = useLocalization();
  return (
    <div className="channel-loading" role="status">
      <svg aria-hidden="true" viewBox="-90 -90 760 760" width="122" height="122">
        <circle className="channel-ripple" cx="290" cy="290" r="350" />
        <path style={{ transformOrigin: "237px 233px" }} d="M 69.6620 326.5485 A 192.0 192.0 0 1 1 401.0193 139.0755 L 349.0970 160.0535 A 136.0 136.0 0 1 0 114.3856 292.8468 Z" />
        <path style={{ transformOrigin: "348px 342px" }} d="M 288.2631 222.9956 A 182.0 182.0 0 1 1 229.3620 478.1243 L 276.3275 447.6245 A 126.0 126.0 0 1 0 317.1052 270.9969 Z" />
        <path style={{ transformOrigin: "176px 440px" }} d="M 212.4640 552.2247 A 118.0 118.0 0 1 1 212.4640 327.7753 L 196.3951 377.2303 A 66.0 66.0 0 1 0 196.3951 502.7697 Z" />
      </svg>
      <span>{locale === "pt-BR" ? "Abrindo Canais" : "Opening Channels"}</span>
    </div>
  );
}
