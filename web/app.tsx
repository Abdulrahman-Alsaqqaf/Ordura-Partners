import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { is_partner_brand_key, PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands";
import type {
  CanonicalOrderStatus,
  CartSelection,
  PartnerCatalogItem,
} from "../shared/models";
import { compute_cart_totals } from "../shared/pricing";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import {
  resolve_partner_api_client,
  type PartnerApiClient,
  type PartnerBootstrapPayload,
} from "./api/partner_api_client";
import { CartDrawer } from "./components/cart_drawer";
import { MenuView } from "./components/menu_view";
import { OrderTracker } from "./components/order_tracker";
import { PartnerHeader, type PartnerTabKey } from "./components/partner_header";
import { PartnerOpsPanel } from "./components/partner_ops_panel";

export interface PartnerAppProps {
  readonly client?: PartnerApiClient;
  readonly initialBrand?: PartnerBrandKey;
  readonly allowBrandSwitch?: boolean;
}

function detect_initial_brand(explicit?: PartnerBrandKey): PartnerBrandKey {
  if (explicit) {
    return explicit;
  }
  if (typeof window !== "undefined") {
    const queryBrand = new URLSearchParams(window.location.search).get("brand") ?? undefined;
    if (is_partner_brand_key(queryBrand)) {
      return queryBrand;
    }
  }
  const envBrand = (import.meta.env.VITE_PARTNER_BRAND as string | undefined)?.trim();
  if (is_partner_brand_key(envBrand)) {
    return envBrand;
  }
  return "partner_a";
}

function make_client_request_id(brand: PartnerBrandKey): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `req-${brand}-${Date.now()}-${rand}`;
}

export function PartnerApp({
  client: injectedClient,
  initialBrand,
  allowBrandSwitch = (import.meta.env.VITE_LOCK_PARTNER_BRAND as string | undefined) !== "true",
}: PartnerAppProps) {
  const [brandKey, setBrandKey] = useState<PartnerBrandKey>(() =>
    detect_initial_brand(initialBrand),
  );
  const [client, setClient] = useState<PartnerApiClient | null>(injectedClient ?? null);
  const [data, setData] = useState<PartnerBootstrapPayload | null>(null);
  const [activeTab, setActiveTab] = useState<PartnerTabKey>("menu");
  const [selectedTenantId, setSelectedTenantId] = useState<string>(SHARED_ORDURA_IDS.tenantRaydan);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    SHARED_ORDURA_IDS.branchSanaaHadda,
  );
  const [cart, setCart] = useState<CartSelection[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [omitPartnerBNoticeId, setOmitPartnerBNoticeId] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [busyOrderRef, setBusyOrderRef] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);

  const promoSyncCounterRef = useRef(1);

  useEffect(() => {
    if (injectedClient) {
      setClient(injectedClient);
      return;
    }
    let cancelled = false;
    void resolve_partner_api_client(brandKey).then((resolved) => {
      if (!cancelled) {
        setClient(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [injectedClient, brandKey]);

  const refreshBrandData = useCallback(
    async (activeClient: PartnerApiClient, targetBrand: PartnerBrandKey) => {
      const payload = await activeClient.bootstrap(targetBrand);
      setData(payload);
    },
    [],
  );

  useEffect(() => {
    if (!client) {
      return;
    }
    let cancelled = false;
    void client
      .bootstrap(brandKey)
      .then((payload) => {
        if (!cancelled) {
          setData(payload);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            kind: "error",
            text: err instanceof Error ? err.message : "تعذر تحميل بيانات الشريك.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [client, brandKey]);

  const brandConfig = data?.brand ?? PARTNER_BRANDS[brandKey];

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = `${brandConfig.nameAr} | محاكي تكامل ORDURA`;
    }
  }, [brandConfig.nameAr]);

  const activeRestaurant = useMemo(
    () =>
      data?.restaurants.find((r) => r.tenantId === selectedTenantId) ?? data?.restaurants[0] ?? null,
    [data, selectedTenantId],
  );
  const activeBranch = useMemo(
    () =>
      activeRestaurant?.branches.find((b) => b.branchId === selectedBranchId) ??
      activeRestaurant?.branches[0] ??
      null,
    [activeRestaurant, selectedBranchId],
  );

  const activeCatalog = useMemo(
    () => (data && activeRestaurant ? (data.catalogs[activeRestaurant.tenantId] ?? []) : []),
    [data, activeRestaurant],
  );
  const activePromotions = useMemo(
    () => (data && activeRestaurant ? (data.promotions[activeRestaurant.tenantId] ?? []) : []),
    [data, activeRestaurant],
  );

  const cartItemCount = useMemo(() => cart.reduce((sum, s) => sum + s.quantity, 0), [cart]);
  const cartTotalMinor = useMemo(() => {
    if (!activeRestaurant || !activeBranch || cart.length === 0) {
      return 0;
    }
    try {
      return compute_cart_totals({
        selections: cart,
        catalog: activeCatalog,
        promotions: activePromotions,
        branchId: activeBranch.branchId,
        deliveryFeeMinor: activeRestaurant.deliveryFeeMinor,
      }).totalMinor;
    } catch {
      return 0;
    }
  }, [activeRestaurant, activeBranch, cart, activeCatalog, activePromotions]);

  const handleSwitchBrand = (nextBrand: PartnerBrandKey) => {
    setBrandKey(nextBrand);
    setCart([]);
    setCartOpen(false);
    setFeedback({
      kind: "info",
      text: `تم التبديل إلى ${PARTNER_BRANDS[nextBrand].nameAr} (${PARTNER_BRANDS[nextBrand].sourceCode}).`,
    });
  };

  const handleAddToCart = (item: PartnerCatalogItem, modifierIds: readonly string[]) => {
    setCart((prev) => {
      const sortedKey = [...modifierIds].sort().join("|");
      const existingIdx = prev.findIndex(
        (entry) =>
          entry.canonicalMenuItemId === item.canonicalMenuItemId &&
          [...entry.modifierIds].sort().join("|") === sortedKey,
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        const existing = next[existingIdx];
        if (existing) {
          next[existingIdx] = { ...existing, quantity: existing.quantity + 1 };
        }
        return next;
      }
      return [...prev, { canonicalMenuItemId: item.canonicalMenuItemId, quantity: 1, modifierIds }];
    });
    setFeedback({ kind: "info", text: `تمت إضافة «${item.nameAr}» إلى السلة.` });
  };

  const handleUpdateCartQuantity = (index: number, delta: number) => {
    setCart((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) {
        return prev;
      }
      const nextQty = current.quantity + delta;
      if (nextQty <= 0) {
        next.splice(index, 1);
      } else {
        next[index] = { ...current, quantity: nextQty };
      }
      return next;
    });
  };

  const handleRemoveCartLine = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmitOrder = async () => {
    if (!client || !activeRestaurant || !activeBranch || cart.length === 0) {
      return;
    }
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await client.create_order(brandKey, {
        tenantId: activeRestaurant.tenantId,
        branchId: activeBranch.branchId,
        clientRequestId: make_client_request_id(brandKey),
        selections: cart,
        omitPartnerBNoticeId: brandKey === "partner_b" ? omitPartnerBNoticeId : undefined,
      });
      await refreshBrandData(client, brandKey);
      setCart([]);
      setCartOpen(false);
      setActiveTab("orders");
      setFeedback({
        kind: "info",
        text: `تم إنشاء الطلب ${result.order.orderRef} وإرساله عبر قناة ${brandConfig.sourceCode}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "فشل إرسال الطلب.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAdvanceStatus = async (orderRef: string, nextStatus: CanonicalOrderStatus) => {
    if (!client) return;
    setBusyOrderRef(orderRef);
    try {
      await client.update_order_status(brandKey, orderRef, nextStatus, {
        omitPartnerBNoticeId: brandKey === "partner_b" ? omitPartnerBNoticeId : undefined,
      });
      await refreshBrandData(client, brandKey);
      setFeedback({ kind: "info", text: `تم تحديث حالة الطلب ${orderRef} إلى ${nextStatus}.` });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "تعذر تحديث الحالة." });
    } finally {
      setBusyOrderRef(null);
    }
  };

  const handleCancelOrder = async (orderRef: string) => {
    if (!client) return;
    setBusyOrderRef(orderRef);
    try {
      await client.update_order_status(brandKey, orderRef, "CANCELLED", {
        cancelReason: "إلغاء تجريبي من لوحة عمليات الشريك",
      });
      await refreshBrandData(client, brandKey);
      setFeedback({ kind: "info", text: `تم إلغاء الطلب ${orderRef} وإرسال إشعار الإلغاء إلى ORDURA.` });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "تعذر إلغاء الطلب." });
    } finally {
      setBusyOrderRef(null);
    }
  };

  const handleReplayOrRetry = async (
    orderRef: string,
    deliveryId: string,
    isDuplicate: boolean,
  ) => {
    if (!client) return;
    setBusyOrderRef(orderRef);
    try {
      await client.replay_or_retry_delivery(brandKey, orderRef, deliveryId, isDuplicate);
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: isDuplicate
          ? `تمت إعادة إرسال نفس delivery_id (${deliveryId}) للتحقق من عدم التكرار IDM-5.`
          : `تمت إعادة محاولة الإرسال الآمن للطلب ${orderRef}.`,
      });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "فشلت إعادة الإرسال." });
    } finally {
      setBusyOrderRef(null);
    }
  };

  const handleRefreshReceipts = async (orderRef: string) => {
    if (!client) return;
    setBusyOrderRef(orderRef);
    try {
      await client.refresh_receipts(brandKey, orderRef);
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: `تم تحديث إيصالات الاستقبال للطلب ${orderRef} من ORDURA.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "تعذر تحديث الإيصالات من ORDURA.",
      });
    } finally {
      setBusyOrderRef(null);
    }
  };

  const handleApplyPartnerAOnlyPromo = async () => {
    if (!client) return;
    setIsSyncing(true);
    try {
      promoSyncCounterRef.current += 1;
      const version = promoSyncCounterRef.current;
      const now = Date.now();
      const res = await client.push_promotion_sync("partner_a", {
        idempotencyKey: `sync-promo-partner-a-v${version}`,
        syncVersion: version,
        tenantId: SHARED_ORDURA_IDS.tenantRaydan,
        action: "UPSERT",
        promotion: {
          promotionId: "promo-raydan-burmah-20",
          nameAr: "عرض وصّلي الحصري على البرمة",
          badgeAr: "خصم 20% حصري لـ Partner A",
          discountType: "PERCENTAGE",
          discountValue: 20,
          targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
          targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
          startsAtIso: new Date(now - 60_000).toISOString(),
          endsAtIso: new Date(now + 48 * 3_600_000).toISOString(),
          isActive: true,
          syncVersion: version,
        },
      });
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: `نتيجة مزامنة Partner A: ${res.outcome} — أصبحت «برمة لحم بلدي» 4,400 ر.ي في Partner A بينما تبقى 5,500 ر.ي في Partner B.`,
      });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "فشلت مزامنة العرض." });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExpirePartnerAPromo = async () => {
    if (!client) return;
    setIsSyncing(true);
    try {
      promoSyncCounterRef.current += 1;
      const version = promoSyncCounterRef.current;
      const now = Date.now();
      await client.push_promotion_sync("partner_a", {
        idempotencyKey: `sync-promo-partner-a-expire-v${version}`,
        syncVersion: version,
        tenantId: SHARED_ORDURA_IDS.tenantRaydan,
        action: "EXPIRE",
        promotion: {
          promotionId: "promo-raydan-burmah-20",
          nameAr: "عرض وصّلي الحصري على البرمة",
          badgeAr: "خصم 20% حصري لـ Partner A",
          discountType: "PERCENTAGE",
          discountValue: 20,
          targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
          targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
          startsAtIso: new Date(now - 120_000).toISOString(),
          endsAtIso: new Date(now - 60_000).toISOString(),
          isActive: false,
          syncVersion: version,
        },
      });
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: "تم إنهاء العرض في Partner A واستعادة السعر الطبيعي (5,500 ر.ي).",
      });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "فشل إنهاء العرض." });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleTestStaleAndDuplicatePromo = async () => {
    if (!client) return;
    setIsSyncing(true);
    try {
      const now = Date.now();
      const stale = await client.push_promotion_sync(brandKey, {
        idempotencyKey: `stale-promo-${Date.now()}`,
        syncVersion: 1,
        tenantId: SHARED_ORDURA_IDS.tenantRaydan,
        action: "UPSERT",
        promotion: {
          promotionId: "promo-raydan-burmah-20",
          nameAr: "نسخة عرض قديمة",
          badgeAr: "خصم 5%",
          discountType: "PERCENTAGE",
          discountValue: 5,
          targetItemIds: [SHARED_ORDURA_IDS.itemBurmah],
          targetBranchIds: [SHARED_ORDURA_IDS.branchSanaaHadda],
          startsAtIso: new Date(now - 60_000).toISOString(),
          endsAtIso: new Date(now + 3_600_000).toISOString(),
          isActive: true,
          syncVersion: 1,
        },
      });
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: `نتيجة اختبار النسخة الأقدم على ${brandConfig.nameAr}: ${stale.outcome}. راجع سجل المزامنة أدناه.`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleToggleItemAvailability = async (item: PartnerCatalogItem) => {
    if (!client || !activeRestaurant) return;
    setIsSyncing(true);
    try {
      const nextVersion = item.syncVersion + 1;
      await client.push_catalog_sync(brandKey, {
        idempotencyKey: `sync-avail-${brandKey}-${item.canonicalMenuItemId}-v${nextVersion}`,
        syncVersion: nextVersion,
        tenantId: activeRestaurant.tenantId,
        items: [{ ...item, isAvailable: !item.isAvailable, syncVersion: nextVersion }],
      });
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: `تمت مزامنة توفر «${item.nameAr}» في ${brandConfig.nameAr} إلى: ${
          !item.isAvailable ? "متاح" : "موقوف مؤقتاً"
        }.`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAdjustChannelPrice = async (item: PartnerCatalogItem, deltaMinor: number) => {
    if (!client || !activeRestaurant) return;
    setIsSyncing(true);
    try {
      const nextVersion = item.syncVersion + 1;
      const base = item.channelPriceMinor ?? item.basePriceMinor;
      await client.push_catalog_sync(brandKey, {
        idempotencyKey: `sync-price-${brandKey}-${item.canonicalMenuItemId}-v${nextVersion}`,
        syncVersion: nextVersion,
        tenantId: activeRestaurant.tenantId,
        items: [{ ...item, channelPriceMinor: base + deltaMinor, syncVersion: nextVersion }],
      });
      await refreshBrandData(client, brandKey);
      setFeedback({
        kind: "info",
        text: `تم تحديث سعر قناة ${brandConfig.nameAr} للصنف «${item.nameAr}» (نسخة v${nextVersion}).`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div dir="rtl" className={`partner-shell ${brandConfig.themeClass}`}>
      <PartnerHeader
        brand={brandConfig}
        clientMode={client?.mode ?? "local"}
        bffMode={data?.mode}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        allowBrandSwitch={allowBrandSwitch}
        onSwitchBrand={handleSwitchBrand}
        cartItemCount={cartItemCount}
        cartTotalMinor={cartTotalMinor}
        orderCount={data?.orders.length ?? 0}
        onOpenCart={() => setCartOpen(true)}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        {feedback && (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
              feedback.kind === "error"
                ? "border-rose-300 bg-rose-50 text-rose-900"
                : "border-emerald-300 bg-emerald-50 text-emerald-950"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {!data ? (
          <div className="partner-surface rounded-2xl p-8 text-center text-sm">
            جاري تحميل بيانات {brandConfig.nameAr}...
          </div>
        ) : activeTab === "menu" ? (
          <MenuView
            restaurants={data.restaurants}
            selectedTenantId={activeRestaurant?.tenantId ?? selectedTenantId}
            selectedBranchId={activeBranch?.branchId ?? selectedBranchId}
            onSelectRestaurant={(tenantId, defaultBranchId) => {
              setSelectedTenantId(tenantId);
              setSelectedBranchId(defaultBranchId);
              setCart([]);
            }}
            onSelectBranch={(branchId) => {
              setSelectedBranchId(branchId);
              setCart([]);
            }}
            catalog={activeCatalog}
            promotions={activePromotions}
            onAddToCart={handleAddToCart}
          />
        ) : activeTab === "orders" ? (
          <OrderTracker
            brand={brandConfig}
            orders={data.orders}
            busyOrderRef={busyOrderRef}
            onAdvanceStatus={(ref, nextStatus) => void handleAdvanceStatus(ref, nextStatus)}
            onCancelOrder={(ref) => void handleCancelOrder(ref)}
            onReplayDuplicate={(ref, dlvId) => void handleReplayOrRetry(ref, dlvId, true)}
            onRetryDelivery={(ref, dlvId) => void handleReplayOrRetry(ref, dlvId, false)}
            onRefreshReceipts={(ref) => void handleRefreshReceipts(ref)}
          />
        ) : (
          <PartnerOpsPanel
            brand={brandConfig}
            tenantId={activeRestaurant?.tenantId ?? selectedTenantId}
            catalog={activeCatalog}
            promotions={activePromotions}
            syncAuditLog={data.syncAuditLog}
            isSyncing={isSyncing}
            onApplyPartnerAOnlyPromo={() => void handleApplyPartnerAOnlyPromo()}
            onExpirePartnerAPromo={() => void handleExpirePartnerAPromo()}
            onTestStaleAndDuplicatePromo={() => void handleTestStaleAndDuplicatePromo()}
            onToggleItemAvailability={(item) => void handleToggleItemAvailability(item)}
            onAdjustChannelPrice={(item, delta) => void handleAdjustChannelPrice(item, delta)}
          />
        )}
      </main>

      <CartDrawer
        isOpen={cartOpen}
        brandKey={brandKey}
        restaurantNameAr={activeRestaurant?.nameAr ?? ""}
        branchNameAr={activeBranch?.branchNameAr ?? ""}
        branchId={activeBranch?.branchId ?? ""}
        deliveryFeeMinor={activeRestaurant?.deliveryFeeMinor ?? 0}
        selections={cart}
        catalog={activeCatalog}
        promotions={activePromotions}
        omitPartnerBNoticeId={omitPartnerBNoticeId}
        onToggleOmitNoticeId={setOmitPartnerBNoticeId}
        isSubmitting={isSubmitting}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveLine={handleRemoveCartLine}
        onSubmitOrder={() => void handleSubmitOrder()}
        onClose={() => setCartOpen(false)}
      />
    </div>
  );
}
