import { MapPin, X } from "lucide-react";
import { useState } from "react";
import { YEMEN_CITIES_AND_AREAS } from "../../shared/seed_catalog";

interface LocationModalProps {
  readonly isOpen: boolean;
  readonly selectedCity: string;
  readonly selectedArea: string;
  readonly onApply: (city: string, area: string) => void;
  readonly onClose: () => void;
}

export function LocationModal({
  isOpen,
  selectedCity,
  selectedArea,
  onApply,
  onClose,
}: LocationModalProps) {
  const [city, setCity] = useState(selectedCity);
  const [area, setArea] = useState(selectedArea);

  if (!isOpen) {
    return null;
  }

  const areas = YEMEN_CITIES_AND_AREAS.find((c) => c.city === city)?.areas ?? ["كل المناطق"];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="اختيار المدينة والمنطقة"
    >
      <div
        className="w-full max-w-md rounded-t-3xl p-5 shadow-2xl sm:rounded-3xl"
        style={{ backgroundColor: "var(--p-surface)", color: "var(--p-text-primary)" }}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: "var(--p-border)" }}>
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5" style={{ color: "var(--p-primary)" }} aria-hidden="true" />
            <h2 className="text-base font-extrabold">اختر المدينة والمنطقة</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-lg p-1.5 hover:bg-black/5">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <p className="mb-2 text-xs font-bold" style={{ color: "var(--p-text-secondary)" }}>
              المدينة
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCity("كل المدن");
                  setArea("كل المناطق");
                }}
                className="rounded-xl border px-3 py-2 text-xs font-bold transition"
                style={
                  city === "كل المدن"
                    ? { backgroundColor: "var(--p-primary)", borderColor: "var(--p-primary)", color: "#fff" }
                    : { borderColor: "var(--p-border)", backgroundColor: "var(--p-surface-subtle)" }
                }
              >
                كل المدن اليمنية
              </button>
              {YEMEN_CITIES_AND_AREAS.map((entry) => (
                <button
                  key={entry.city}
                  type="button"
                  onClick={() => {
                    setCity(entry.city);
                    setArea("كل المناطق");
                  }}
                  className="rounded-xl border px-3 py-2 text-xs font-bold transition"
                  style={
                    city === entry.city
                      ? { backgroundColor: "var(--p-primary)", borderColor: "var(--p-primary)", color: "#fff" }
                      : { borderColor: "var(--p-border)", backgroundColor: "var(--p-surface-subtle)" }
                  }
                >
                  {entry.city}
                </button>
              ))}
            </div>
          </div>

          {city !== "كل المدن" && (
            <div>
              <p className="mb-2 text-xs font-bold" style={{ color: "var(--p-text-secondary)" }}>
                المنطقة داخل {city}
              </p>
              <div className="flex flex-wrap gap-2">
                {areas.map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setArea(a)}
                    className="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                    style={
                      area === a
                        ? { backgroundColor: "var(--p-primary-soft)", borderColor: "var(--p-primary)", color: "var(--p-primary-ink)" }
                        : { borderColor: "var(--p-border)" }
                    }
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onApply(city, area);
              onClose();
            }}
            className="partner-btn-primary w-full rounded-xl py-3 text-sm font-bold"
          >
            تأكيد الموقع
          </button>
        </div>
      </div>
    </div>
  );
}
