import { MapPin, X } from "lucide-react";
import { useEffect, useState } from "react";
import { ALL_SERVICE_DISTRICTS, SERVICE_CITY, SERVICE_DISTRICTS } from "../../shared/service_area";

interface LocationModalProps {
  readonly isOpen: boolean;
  readonly selectedArea: string;
  readonly onApply: (area: string) => void;
  readonly onClose: () => void;
}

export function LocationModal({
  isOpen,
  selectedArea,
  onApply,
  onClose,
}: LocationModalProps) {
  const [area, setArea] = useState(selectedArea);

  useEffect(() => {
    if (isOpen) {
      setArea(selectedArea);
    }
  }, [isOpen, selectedArea]);

  if (!isOpen) {
    return null;
  }

  const areas = [ALL_SERVICE_DISTRICTS, ...SERVICE_DISTRICTS];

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
              المنطقة داخل {SERVICE_CITY}
            </p>
            <div className="flex flex-wrap gap-2">
              {areas.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  onClick={() => setArea(entry)}
                  aria-pressed={area === entry}
                  className="rounded-full border px-3 py-1.5 text-xs font-semibold transition"
                  style={
                    area === entry
                      ? { backgroundColor: "var(--p-primary-soft)", borderColor: "var(--p-primary)", color: "var(--p-primary-ink)" }
                      : { borderColor: "var(--p-border)" }
                  }
                >
                  {entry}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onApply(area);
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
