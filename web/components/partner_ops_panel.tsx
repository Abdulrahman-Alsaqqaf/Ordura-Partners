import { ShieldCheck, Sparkles, ToggleLeft, ToggleRight } from "lucide-react";
import type { PartnerBrandConfig } from "../../shared/brands";
import type {
  InboundSyncAuditEntry,
  PartnerCatalogItem,
  PartnerPromotion,
} from "../../shared/models";
import { format_yer_display } from "../../shared/pricing";
import { OrduraBrandBadge } from "./ordura_brand_badge";

interface PartnerOpsPanelProps {
  readonly brand: PartnerBrandConfig;
  readonly tenantId: string;
  readonly catalog: readonly PartnerCatalogItem[];
  readonly promotions: readonly PartnerPromotion[];
  readonly syncAuditLog: readonly InboundSyncAuditEntry[];
  readonly isSyncing: boolean;
  readonly onApplyPartnerAOnlyPromo: () => void;
  readonly onExpirePartnerAPromo: () => void;
  readonly onTestStaleAndDuplicatePromo: () => void;
  readonly onToggleItemAvailability: (item: PartnerCatalogItem) => void;
  readonly onAdjustChannelPrice: (item: PartnerCatalogItem, deltaMinor: number) => void;
}

export function PartnerOpsPanel({
  brand,
  catalog,
  promotions,
  syncAuditLog,
  isSyncing,
  onApplyPartnerAOnlyPromo,
  onExpirePartnerAPromo,
  onTestStaleAndDuplicatePromo,
  onToggleItemAvailability,
  onAdjustChannelPrice,
}: PartnerOpsPanelProps) {
  const activePromos = promotions.filter((p) => p.isActive);

  return (
    <section className="space-y-6" aria-label="لوحة عمليات الشريك ومزامنة الكتالوج والعروض">
      {/* Mandatory Partner A-only Promotion Isolation Demonstration */}
      <div className="partner-promo-card space-y-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-base font-extrabold">
              اختبار مزامنة العروض الموجهة (المثال الإلزامي لـ WS-3)
            </h2>
          </div>
          <span className="inline-flex items-center gap-2">
            <OrduraBrandBadge tone="dark" compact />
            <span className="partner-promo-badge rounded-full px-3 py-0.5 text-xs font-bold">
              Restaurant Dashboard → ORDURA → Partner Sync → Partner App
            </span>
          </span>
        </div>

        <p className="text-xs leading-relaxed">
          يدفع الزر التالي عرض خصم <strong>20%</strong> على <strong>«برمة لحم بلدي»</strong> موجّهاً
          حصراً إلى <strong>Partner A (وصّلي التجريبي)</strong>، فينخفض السعر في Partner A من{" "}
          <strong className="tabular-nums">5,500 ر.ي</strong> إلى{" "}
          <strong className="tabular-nums">4,400 ر.ي</strong> بينما يحتفظ{" "}
          <strong>Partner B (سفرة عدن التجريبي)</strong> بسعره الطبيعي{" "}
          <strong className="tabular-nums">5,500 ر.ي</strong>.
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={isSyncing}
            onClick={onApplyPartnerAOnlyPromo}
            className="partner-btn-primary rounded-xl px-4 py-2 text-xs font-bold"
          >
            تفعيل عرض 20% على البرمة لـ Partner A فقط
          </button>

          <button
            type="button"
            disabled={isSyncing}
            onClick={onExpirePartnerAPromo}
            className="rounded-xl border bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: "var(--p-border)" }}
          >
            إنهاء عرض Partner A واستعادة السعر الطبيعي
          </button>

          <button
            type="button"
            disabled={isSyncing}
            onClick={onTestStaleAndDuplicatePromo}
            className="rounded-xl border bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            style={{ borderColor: "var(--p-border)" }}
          >
            اختبار حماية النسخة الأقدم والتكرار (sync_version / Idempotency)
          </button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Partner Capability Matrix */}
        <div className="partner-surface space-y-3 rounded-2xl p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            <h3 className="text-sm font-extrabold">
              مصفوفة قدرات الشريك (Partner Capability Profile) — {brand.nameAr}
            </h3>
          </div>
          <dl className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="partner-surface-subtle rounded-xl p-3">
              <dt style={{ color: "var(--p-text-secondary)" }}>نمط مزامنة الكتالوج</dt>
              <dd className="mt-1 font-mono font-bold">{brand.capabilities.catalogSyncMode}</dd>
            </div>
            <div className="partner-surface-subtle rounded-xl p-3">
              <dt style={{ color: "var(--p-text-secondary)" }}>نمط العروض</dt>
              <dd className="mt-1 font-mono font-bold">{brand.capabilities.promotionsMode}</dd>
            </div>
            <div className="partner-surface-subtle rounded-xl p-3">
              <dt style={{ color: "var(--p-text-secondary)" }}>العروض المجدولة</dt>
              <dd className="mt-1 font-bold">
                {brand.capabilities.supportsScheduledPromos ? "مدعومة أصلياً" : "تبديل عند البداية/النهاية"}
              </dd>
            </div>
            <div className="partner-surface-subtle rounded-xl p-3">
              <dt style={{ color: "var(--p-text-secondary)" }}>حد الدفعة / معدل الإرسال</dt>
              <dd className="mt-1 tabular-nums font-bold">
                {brand.capabilities.maxBatchSize} صنف · {brand.capabilities.outboundRateLimitRpm} طلب/دقيقة
              </dd>
            </div>
          </dl>
          <p className="text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
            العروض النشطة حالياً على {brand.nameAr}: <strong>{activePromos.length}</strong>
          </p>
        </div>

        {/* Live Item Sync Controls for Active Brand */}
        <div className="partner-surface space-y-3 rounded-2xl p-5">
          <h3 className="text-sm font-extrabold">
            محاكاة تحديث الأصناف والأسعار والتوفر على {brand.nameAr}
          </h3>
          <div className="space-y-2">
            {catalog.map((item) => {
              const currentPrice = item.channelPriceMinor ?? item.basePriceMinor;
              return (
                <div
                  key={item.canonicalMenuItemId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                  style={{ borderColor: "var(--p-border)" }}
                >
                  <div>
                    <p className="font-bold">
                      {item.nameAr}{" "}
                      <span className="font-mono text-[10px] opacity-70">v{item.syncVersion}</span>
                    </p>
                    <p className="tabular-nums text-[11px]" style={{ color: "var(--p-text-secondary)" }}>
                      السعر الحالي: {format_yer_display(currentPrice)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => onAdjustChannelPrice(item, 250_000)}
                      className="rounded-lg border px-2 py-1 text-[11px] font-semibold hover:bg-black/5"
                      style={{ borderColor: "var(--p-border)" }}
                    >
                      +250 ر.ي
                    </button>
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => onToggleItemAvailability(item)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold hover:bg-black/5"
                      style={{ borderColor: "var(--p-border)" }}
                    >
                      {item.isAvailable ? (
                        <>
                          <ToggleRight className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                          <span>متاح</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="h-4 w-4 text-rose-700" aria-hidden="true" />
                          <span>موقوف</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Inbound Sync Audit Log */}
      <div className="partner-surface space-y-3 rounded-2xl p-5">
        <h3 className="text-sm font-extrabold">
          سجل مزامنة الشريك الواردة (Inbound Sync Audit Log) — {brand.nameAr}
        </h3>
        {syncAuditLog.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--p-text-secondary)" }}>
            لم يستقبل هذا الشريك عمليات مزامنة بعد. جرّب تفعيل عرض Partner A أو تعديل توفر صنف أعلاه.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: "var(--p-border)" }}>
            <table className="w-full text-right text-xs">
              <thead style={{ backgroundColor: "var(--p-surface-subtle)" }}>
                <tr>
                  <th className="px-3 py-2 font-bold">النتيجة</th>
                  <th className="px-3 py-2 font-bold">النوع</th>
                  <th className="px-3 py-2 font-bold">النسخة</th>
                  <th className="px-3 py-2 font-bold">الملخص</th>
                  <th className="px-3 py-2 font-bold">مفتاح Idempotency</th>
                </tr>
              </thead>
              <tbody>
                {syncAuditLog.map((entry, idx) => (
                  <tr
                    key={`${entry.idempotencyKey}-${idx}`}
                    className="border-t"
                    style={{ borderColor: "var(--p-border)" }}
                  >
                    <td className="px-3 py-2 font-mono font-bold">{entry.outcome}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{entry.entityType}</td>
                    <td className="px-3 py-2 tabular-nums">v{entry.syncVersion}</td>
                    <td className="px-3 py-2">{entry.summaryAr}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{entry.idempotencyKey}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
