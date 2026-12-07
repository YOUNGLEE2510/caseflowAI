import { Rows2, Rows3 } from "lucide-react";
import { useLocale } from "../i18n";
import { useDensity, type DensityPreference } from "../density";
import { PreferenceMenu } from "./PreferenceMenu";

/** Density picker: comfortable rows or compact rows for long queues. */
export function DensitySwitcher() {
  const { preference, setPreference } = useDensity();
  const { text } = useLocale();
  const Icon = preference === "compact" ? Rows3 : Rows2;
  return (
    <PreferenceMenu<DensityPreference>
      className="density-menu"
      compact
      label={text("Mật độ hiển thị", "Display density")}
      value={preference}
      onChange={setPreference}
      options={[
        { value: "comfortable", label: text("Thoải mái", "Comfortable"), icon: <Rows2 size={16} /> },
        { value: "compact", label: text("Gọn (nhiều dòng hơn)", "Compact (more rows)"), icon: <Rows3 size={16} /> }
      ]}
      buttonContent={<Icon size={18} aria-hidden="true" />}
    />
  );
}
