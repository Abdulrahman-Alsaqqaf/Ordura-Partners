import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { with_view_transition } from "./view_transition";
import { RefreshCw, Share, X } from "lucide-react";
import { is_partner_brand_key, PARTNER_BRANDS, type PartnerBrandKey } from "../shared/brands";
import type {
  CartSelection,
  PartnerAddressDTO,
  PartnerCatalogItem,
  PartnerCustomerDTO,
  PartnerOrderRecord,
} from "../shared/models";
import { compute_cart_totals } from "../shared/pricing";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import {
  ALL_SERVICE_DISTRICTS,
  get_service_restaurants,
  is_service_city,
  SERVICE_CITY,
  SERVICE_DISTRICTS,
} from "../shared/service_area";
import {
  resolve_partner_api_client,
  type PartnerApiClient,
  type PartnerBootstrapPayload,
} from "./api/partner_api_client";
import { BottomNav, type AppScreenKey } from "./components/bottom_nav";
import { CartDrawer } from "./components/cart_drawer";
import { CustomerAuthModal } from "./components/customer_auth_modal";
import { HomeView } from "./components/home_view";
import { ItemDetailModal } from "./components/item_detail_modal";
import { LocationModal } from "./components/location_modal";
import { OrderTracker } from "./components/order_tracker";
import { PartnerHeader } from "./components/partner_header";
import { PartnerLogo } from "./components/partner_logo";
import { ProfileView } from "./components/profile_view";
import { RestaurantDetailView } from "./components/restaurant_detail_view";
import { use_online_status, use_pwa_install } from "./pwa";

export interface PartnerAppProps {
  readonly client?: PartnerApiClient;
  readonly initialBrand?: PartnerBrandKey;
}

interface PersistedCartState {
  readonly tenantId: string;
  readonly branchId: string;
  readonly items: readonly CartSelection[];
}

function detect_initial_brand(explicit?: PartnerBrandKey): PartnerBrandKey {
  if (explicit) return explicit;
  if (typeof window !== "undefined") {
    const queryBrand = new URLSearchParams(window.location.search).get("brand") ?? undefined;
    if (is_partner_brand_key(queryBrand)) return queryBrand;
  }
  const envBrand = (import.meta.env.VITE_PARTNER_BRAND as string | undefined)?.trim();
  if (is_partner_brand_key(envBrand)) return envBrand;
  return "partner_a";
}

function make_client_request_id(brand: PartnerBrandKey): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `req-${brand}-${Date.now()}-${rand}`;
}

const session_key = (b: PartnerBrandKey) => `partner_session_${b}`;
const location_key = (b: PartnerBrandKey) => `partner_location_${b}`;
const cart_key = (b: PartnerBrandKey) => `partner_cart_${b}`;
const guest_orders_key = (b: PartnerBrandKey) => `partner_guest_orders_${b}`;

function read_json<T>(key: string): T | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write_json(key: string, val: unknown): void {
  try {
    if (typeof window === "undefined") return;
    if (val === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

function read_session_token(b: PartnerBrandKey): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(session_key(b)) : null;
  } catch {
    return null;
  }
}

function write_session_token(b: PartnerBrandKey, token: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (token) window.localStorage.setItem(session_key(b), token);
    else window.localStorage.removeItem(session_key(b));
  } catch {
    // ignore
  }
}

function read_saved_location(b: PartnerBrandKey): { city: string; area: string } {
  const parsed = read_json<{ city?: string; area?: string }>(location_key(b));
  const district = SERVICE_DISTRICTS.find((entry) => entry === parsed?.area);
  return { city: SERVICE_CITY, area: parsed?.city === SERVICE_CITY && district ? district : ALL_SERVICE_DISTRICTS };
}

function read_saved_cart(b: PartnerBrandKey): PersistedCartState {
  const parsed = read_json<PersistedCartState>(cart_key(b));
  if (parsed && Array.isArray(parsed.items)) return parsed;
  return {
    tenantId: SHARED_ORDURA_IDS.tenantRaydan,
    branchId: SHARED_ORDURA_IDS.branchSanaaHadda,
    items: [],
  };
}

function read_guest_order_refs(b: PartnerBrandKey): string[] {
  const parsed = read_json<string[]>(guest_orders_key(b));
  return Array.isArray(parsed) ? parsed : [];
}

export function PartnerApp({ client: injectedClient, initialBrand }: PartnerAppProps) {
  const brandKey = useMemo(() => detect_initial_brand(initialBrand), [initialBrand]);
  const initialCart = useMemo(() => read_saved_cart(brandKey), [brandKey]);
  const initialLoc = useMemo(() => read_saved_location(brandKey), [brandKey]);

  const isOnline = use_online_status();
  const pwaInstall = use_pwa_install();

  const [client, setClient] = useState<PartnerApiClient | null>(injectedClient ?? null);
  const [data, setData] = useState<PartnerBootstrapPayload | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<AppScreenKey>("home");
  const homeScrollRef = useRef(0);
  const shownScreenRef = useRef<AppScreenKey>("home");

  const navigateTo = useCallback((screen: AppScreenKey) => {
    if (shownScreenRef.current === "home") homeScrollRef.current = document.documentElement.scrollTop;
    with_view_transition(() => setActiveScreen(screen));
  }, []);

  // Every screen opens at its top. Going back from a restaurant returns to the same place in the list.
  useLayoutEffect(() => {
    const previous = shownScreenRef.current;
    if (previous === activeScreen) return;
    shownScreenRef.current = activeScreen;
    document.documentElement.scrollTop =
      previous === "restaurant" && activeScreen === "home" ? homeScrollRef.current : 0;
  }, [activeScreen]);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(initialCart.tenantId);
  const [selectedBranchId, setSelectedBranchId] = useState<string>(initialCart.branchId);
  const selectedCity = SERVICE_CITY;
  const [selectedArea, setSelectedArea] = useState<string>(initialLoc.area);
  const [locationOpen, setLocationOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<PartnerCatalogItem | null>(null);
  const [cart, setCart] = useState<CartSelection[]>([...initialCart.items]);
  const [cartOpen, setCartOpen] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [customer, setCustomer] = useState<PartnerCustomerDTO | null>(null);
  const [addresses, setAddresses] = useState<readonly PartnerAddressDTO[]>([]);
  const [loadedOrders, setLoadedOrders] = useState<{
    brand: PartnerBrandKey;
    token: string | null;
    orders: readonly PartnerOrderRecord[];
  } | null>(null);
  const customerOrders = loadedOrders && loadedOrders.brand === brandKey && loadedOrders.token === sessionToken
    ? loadedOrders.orders
    : [];
  const orderLoadId = useRef(0);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyOrderRef, setBusyOrderRef] = useState<string | null>(null);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [swUpdateReg, setSwUpdateReg] = useState<ServiceWorkerRegistration | null>(null);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);

  // Good news leaves by itself. An error stays until it is read and closed.
  useEffect(() => {
    if (feedback?.kind !== "info") return undefined;
    const timer = window.setTimeout(() => setFeedback(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Kept strictly stable across retries for the same cart submission -> guarantees ZERO duplicates!
  const pendingReqIdRef = useRef<string | null>(null);

  const brandConfig = data?.brand ?? PARTNER_BRANDS[brandKey];

  useEffect(() => {
    const handler = (e: Event) => {
      const reg = (e as CustomEvent<ServiceWorkerRegistration>).detail;
      if (reg) setSwUpdateReg(reg);
    };
    window.addEventListener("partner-sw-update", handler);
    return () => window.removeEventListener("partner-sw-update", handler);
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.title = `${brandConfig.nameAr} | طلب وتوصيل الطعام`;
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", brandConfig.colors.primary);
    }
  }, [brandConfig.nameAr, brandConfig.colors.primary]);

  // Persist cart on every change (survives app reopen & offline reloads)
  useEffect(() => {
    write_json(cart_key(brandKey), {
      tenantId: selectedTenantId,
      branchId: selectedBranchId,
      items: cart,
    } satisfies PersistedCartState);
  }, [brandKey, selectedTenantId, selectedBranchId, cart]);

  useEffect(() => {
    if (injectedClient) {
      setClient(injectedClient);
      return;
    }
    let cancelled = false;
    void resolve_partner_api_client(brandKey).then((resolved) => {
      if (!cancelled) setClient(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [injectedClient, brandKey]);

  const loadOrders = useCallback(
    async (activeClient: PartnerApiClient, token: string | null) => {
      const loadId = ++orderLoadId.current;
      let orders: readonly PartnerOrderRecord[] = [];
      if (token && activeClient.list_my_orders) {
        orders = await activeClient.list_my_orders(brandKey, token);
      } else if (activeClient.mode === "local" && activeClient.get_order_by_ref) {
        const loaded = await Promise.all(
          read_guest_order_refs(brandKey).map((ref) => activeClient.get_order_by_ref!(brandKey, ref, null)),
        );
        orders = loaded
          .filter((order): order is PartnerOrderRecord => order !== null)
          .sort((a, b) => b.placedAtIso.localeCompare(a.placedAtIso));
      }
      if (loadId === orderLoadId.current) {
        setLoadedOrders({ brand: brandKey, token, orders });
      }
    },
    [brandKey],
  );

  const loadAddresses = useCallback(
    async (activeClient: PartnerApiClient, token: string | null) => {
      if (!token || !activeClient.list_customer_addresses) {
        setAddresses([]);
        return;
      }
      const list = (await activeClient.list_customer_addresses(brandKey, token))
        .filter((address) => is_service_city(address.city));
      setAddresses(list);
      const def = list.find((a) => a.isDefault) ?? list[0];
      if (def) {
        const formatted = [def.city, def.area, def.streetAddress].filter(Boolean).join("، ");
        setDeliveryAddress((prev) => prev || formatted);
      }
    },
    [brandKey],
  );

  const refreshBootstrap = useCallback(
    async (activeClient: PartnerApiClient) => {
      const payload = await activeClient.bootstrap(brandKey);
      const restaurants = get_service_restaurants(payload.restaurants);
      setData({ ...payload, restaurants });
      setBootstrapError(null);
      setSelectedTenantId((prev) =>
        restaurants.some((restaurant) => restaurant.tenantId === prev)
          ? prev
          : restaurants[0]?.tenantId ?? prev,
      );
    },
    [brandKey],
  );

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void refreshBootstrap(client).catch((err) => {
      if (!cancelled) {
        setBootstrapError(
          err instanceof Error
            ? err.message
            : "تعذّر الاتصال بالخادم. تحقق من اتصال الإنترنت وأعد المحاولة.",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, refreshBootstrap]);

  // Restore signed-in session, addresses, and personal orders
  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    const browserSession = client.mode === "bff";
    if (browserSession) write_session_token(brandKey, null);
    const tok = browserSession ? crypto.randomUUID() : read_session_token(brandKey);
    setSessionToken(null);
    if (!tok || !client.get_current_customer) {
      setCustomer(null);
      setAddresses([]);
      void loadOrders(client, null).catch(() => undefined);
      return;
    }
    void client.get_current_customer(brandKey, tok).then((found) => {
      if (cancelled) return;
      if (found) {
        setSessionToken(tok);
        setCustomer(found);
        setDeliveryAddress((prev) => prev || found.deliveryAddress);
        void loadAddresses(client, tok).catch(() => undefined);
        void loadOrders(client, tok).catch(() => undefined);
      } else {
        write_session_token(brandKey, null);
        setSessionToken(null);
        setCustomer(null);
        setAddresses([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, brandKey, loadAddresses, loadOrders]);

  // Poll real order statuses while customer views Orders screen & is online
  useEffect(() => {
    if (!client || !isOnline || activeScreen !== "orders") return;
    const id = window.setInterval(() => {
      void loadOrders(client, sessionToken).catch(() => undefined);
    }, 6000);
    return () => window.clearInterval(id);
  }, [client, isOnline, activeScreen, sessionToken, loadOrders]);

  // Re-sync bootstrap & orders automatically when connection returns
  useEffect(() => {
    if (!client || !isOnline) return;
    void refreshBootstrap(client).catch(() => undefined);
    void loadOrders(client, sessionToken).catch(() => undefined);
  }, [isOnline, client, refreshBootstrap, loadOrders, sessionToken]);

  const activeRestaurant = useMemo(
    () =>
      data?.restaurants.find((r) => r.tenantId === selectedTenantId) ??
      data?.restaurants[0] ??
      null,
    [data, selectedTenantId],
  );
  const activeBranch = useMemo(
    () =>
      activeRestaurant?.branches.find((b) => b.branchId === selectedBranchId) ??
      activeRestaurant?.branches.find((b) => b.isActive) ??
      activeRestaurant?.branches[0] ??
      null,
    [activeRestaurant, selectedBranchId],
  );
  useEffect(() => {
    if (!data || cart.length === 0 || activeBranch?.branchId === selectedBranchId) return;
    setCart([]);
    pendingReqIdRef.current = null;
  }, [data, activeBranch, selectedBranchId, cart.length]);

  const activeCatalog = useMemo(
    () => (data && activeRestaurant ? data.catalogs[activeRestaurant.tenantId] ?? [] : []),
    [data, activeRestaurant],
  );
  const activePromotions = useMemo(
    () => (data && activeRestaurant ? data.promotions[activeRestaurant.tenantId] ?? [] : []),
    [data, activeRestaurant],
  );

  const cartItemCount = useMemo(() => cart.reduce((sum, s) => sum + s.quantity, 0), [cart]);
  const cartTotalMinor = useMemo(() => {
    if (!activeRestaurant || !activeBranch || cart.length === 0) return 0;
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

  const openCart = () => {
    setFeedback(null); // The cart itself shows what was added.
    setCartOpen(true);
  };

  const handleOpenRestaurant = (tenantId: string) => {
    const rest = data?.restaurants.find((r) => r.tenantId === tenantId);
    if (!rest) return;
    if (tenantId !== selectedTenantId && cart.length > 0) {
      setCart([]);
      pendingReqIdRef.current = null;
    }
    const defaultBr = rest.branches.find((b) => b.isActive) ?? rest.branches[0];
    if (shownScreenRef.current === "home") homeScrollRef.current = document.documentElement.scrollTop;
    with_view_transition(() => {
      setSelectedTenantId(tenantId);
      if (defaultBr) setSelectedBranchId(defaultBr.branchId);
      setActiveScreen("restaurant");
    });
  };

  const handleAddToCart = (item: PartnerCatalogItem, modifierIds: readonly string[], quantity = 1) => {
    if (!item.isAvailable) {
      setFeedback({ kind: "error", text: `عذراً، «${item.nameAr}» غير متاح للطلب حالياً.` });
      return;
    }
    pendingReqIdRef.current = null;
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
        if (existing) next[existingIdx] = { ...existing, quantity: existing.quantity + quantity };
        return next;
      }
      return [...prev, { canonicalMenuItemId: item.canonicalMenuItemId, quantity, modifierIds }];
    });
    setFeedback({ kind: "info", text: `تمت إضافة «${item.nameAr}» إلى السلة.` });
  };

  const handleUpdateCartQuantity = (index: number, delta: number) => {
    pendingReqIdRef.current = null;
    setCart((prev) => {
      const next = [...prev];
      const current = next[index];
      if (!current) return prev;
      const nextQty = current.quantity + delta;
      if (nextQty <= 0) next.splice(index, 1);
      else next[index] = { ...current, quantity: nextQty };
      return next;
    });
  };

  const handleRemoveCartLine = (index: number) => {
    pendingReqIdRef.current = null;
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleInstallPwa = async () => {
    const res = await pwaInstall.promptInstall();
    if (res === "ios-instructions") {
      setIosGuideOpen(true);
    } else if (res === "accepted") {
      setFeedback({ kind: "info", text: `تم تثبيت تطبيق ${brandConfig.nameAr} بنجاح.` });
    }
  };

  const handleRegisterCustomer = async (input: {
    readonly fullName: string;
    readonly phone: string;
    readonly password: string;
    readonly deliveryAddress: string;
  }) => {
    if (!client?.register_customer) return;
    if (!isOnline) {
      setAuthError("لا يوجد اتصال بالإنترنت حالياً.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const auth = await client.register_customer(brandKey, input);
      if (client.mode === "local") write_session_token(brandKey, auth.sessionToken);
      setSessionToken(auth.sessionToken);
      setCustomer(auth.customer);
      setDeliveryAddress(auth.customer.deliveryAddress);
      setAuthModalOpen(false);
      await Promise.all([
        loadAddresses(client, auth.sessionToken),
        loadOrders(client, auth.sessionToken),
      ]);
      setFeedback({ kind: "info", text: `مرحباً ${auth.customer.fullName}! تم إنشاء حسابك في ${brandConfig.nameAr}.` });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "تعذر إنشاء الحساب.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginCustomer = async (input: { readonly phone: string; readonly password: string }) => {
    if (!client?.login_customer) return;
    if (!isOnline) {
      setAuthError("لا يوجد اتصال بالإنترنت حالياً.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const auth = await client.login_customer(brandKey, input);
      if (client.mode === "local") write_session_token(brandKey, auth.sessionToken);
      setSessionToken(auth.sessionToken);
      setCustomer(auth.customer);
      setDeliveryAddress(auth.customer.deliveryAddress);
      setAuthModalOpen(false);
      await Promise.all([
        loadAddresses(client, auth.sessionToken),
        loadOrders(client, auth.sessionToken),
      ]);
      setFeedback({ kind: "info", text: `أهلاً بعودتك، ${auth.customer.fullName}.` });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "بيانات الدخول غير صحيحة.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogoutCustomer = async () => {
    if (client?.logout_customer && sessionToken) {
      try {
        await client.logout_customer(brandKey, sessionToken);
      } catch {
        setFeedback({ kind: "error", text: "تعذّر تسجيل الخروج. حاول مرة أخرى عند عودة الاتصال." });
        return;
      }
    }
    orderLoadId.current += 1;
    write_session_token(brandKey, null);
    setSessionToken(null);
    setCustomer(null);
    setAddresses([]);
    setLoadedOrders(null);
    setDeliveryAddress("");
    pendingReqIdRef.current = null;
    setFeedback({ kind: "info", text: `تم تسجيل الخروج من ${brandConfig.nameAr}.` });
  };

  const handleUpdateProfile = async (fullName: string) => {
    if (!client?.update_customer_profile || !sessionToken || !isOnline) return;
    const updated = await client.update_customer_profile(brandKey, sessionToken, { fullName });
    setCustomer(updated);
    setFeedback({ kind: "info", text: "تم تحديث بيانات حسابك بنجاح." });
  };

  const handleCreateAddress = async (input: {
    readonly label: string;
    readonly city: string;
    readonly area: string;
    readonly streetAddress: string;
    readonly landmark: string;
    readonly isDefault: boolean;
  }) => {
    if (!client?.create_customer_address || !sessionToken || !isOnline) return;
    await client.create_customer_address(brandKey, sessionToken, input);
    await loadAddresses(client, sessionToken);
    setFeedback({ kind: "info", text: "تم حفظ العنوان في حسابك." });
  };

  const handleSetDefaultAddress = async (addressId: string) => {
    if (!client?.update_customer_address || !sessionToken || !isOnline) return;
    await client.update_customer_address(brandKey, sessionToken, addressId, { isDefault: true });
    await loadAddresses(client, sessionToken);
    setFeedback({ kind: "info", text: "تم تعيين العنوان الافتراضي." });
  };

  const handleDeleteAddress = async (addressId: string) => {
    if (!client?.delete_customer_address || !sessionToken || !isOnline) return;
    await client.delete_customer_address(brandKey, sessionToken, addressId);
    await loadAddresses(client, sessionToken);
    setFeedback({ kind: "info", text: "تم حذف العنوان." });
  };

  const handleSubmitOrder = async () => {
    if (!client || !activeRestaurant || !activeBranch || cart.length === 0) return;
    if (activeRestaurant.isOpen === false || !activeBranch.isActive || activeBranch.branchId !== selectedBranchId) {
      setFeedback({ kind: "error", text: "الفرع المحدد غير متاح لاستقبال الطلبات حالياً." });
      return;
    }
    if (!isOnline) {
      setFeedback({
        kind: "error",
        text: "لا يوجد اتصال بالإنترنت. لا يمكن تأكيد الطلب حتى يعود الاتصال.",
      });
      return;
    }
    if (client.mode === "bff" && (!sessionToken || !customer)) {
      setCartOpen(false);
      setAuthError(null);
      setAuthModalOpen(true);
      setFeedback({ kind: "info", text: "سجّل الدخول لإرسال طلبك ومتابعته. ستبقى الأصناف في السلة." });
      return;
    }
    if (!deliveryAddress.trim()) {
      setFeedback({ kind: "error", text: "يرجى إدخال أو اختيار عنوان التوصيل قبل تأكيد الطلب." });
      return;
    }
    setIsSubmitting(true);
    setFeedback(null);
    const reqId = pendingReqIdRef.current ?? make_client_request_id(brandKey);
    pendingReqIdRef.current = reqId;
    try {
      const result = await client.create_order(
        brandKey,
        {
          tenantId: activeRestaurant.tenantId,
          branchId: activeBranch.branchId,
          clientRequestId: reqId,
          selections: cart,
          deliveryAddress: deliveryAddress.trim(),
        },
        sessionToken,
      );
      if (client.mode === "local" && !sessionToken) {
        const refs = read_guest_order_refs(brandKey);
        if (!refs.includes(result.order.orderRef)) {
          write_json(guest_orders_key(brandKey), [result.order.orderRef, ...refs].slice(0, 20));
        }
      }
      pendingReqIdRef.current = null;
      // The authenticated checkout response already contains the confirmed order.
      // The orders screen refreshes in the background.
      setLoadedOrders({
        brand: brandKey, token: sessionToken,
        orders: [result.order, ...customerOrders.filter(o => o.orderRef !== result.order.orderRef)],
      });
      setCart([]);
      setCartOpen(false);
      setActiveScreen("orders");
      setFeedback({
        kind: "info",
        text: result.isDuplicateClientRequest
          ? `تم التحقق من طلبك السابق ${result.order.orderRef} دون إنشاء طلب مكرر.`
          : `تم تأكيد طلبك رقم ${result.order.orderRef}. يمكنك إلغاؤه قبل أن نرسله إلى ${activeRestaurant.nameAr}.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "تعذّر إرسال الطلب حالياً. يمكنك إعادة المحاولة بأمان دون تكرار الطلب.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelOrder = async (orderRef: string) => {
    if (!client || !isOnline) return;
    setBusyOrderRef(orderRef);
    try {
      await client.update_order_status(brandKey, orderRef, "CANCELLED", {
        cancelReason: "إلغاء بطلب العميل",
      }, sessionToken);
      await loadOrders(client, sessionToken);
      setFeedback({ kind: "info", text: `تم إلغاء الطلب ${orderRef}.` });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "تعذر إلغاء الطلب." });
    } finally {
      setBusyOrderRef(null);
    }
  };

  // Branded Splash Screen while loading initial catalog
  if (!data && !bootstrapError) {
    return (
      <div
        dir="rtl"
        className={`partner-shell flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center ${brandConfig.themeClass}`}
      >
        <div className="rounded-3xl p-4 shadow-lg" style={{ backgroundColor: "var(--p-primary)" }}>
          <PartnerLogo brandKey={brandKey} alt={`شعار ${brandConfig.nameAr}`} />
        </div>
        <h1 className="text-2xl font-bold" style={{ color: "var(--p-primary)" }}>
          {brandConfig.nameAr}
        </h1>
        <p className="text-xs font-semibold" style={{ color: "var(--p-text-secondary)" }}>
          {brandConfig.taglineAr}
        </p>
      </div>
    );
  }

  return (
    <div dir="rtl" className={`partner-shell pb-24 md:pb-8 ${brandConfig.themeClass}`}>
      <PartnerHeader
        brand={brandConfig}
        isOnline={isOnline}
        canInstall={pwaInstall.canPrompt}
        onInstall={() => void handleInstallPwa()}
        customer={customer}
        selectedCity={selectedCity}
        selectedArea={selectedArea}
        activeScreen={activeScreen}
        onNavigate={navigateTo}
        onOpenLocation={() => setLocationOpen(true)}
        onOpenAuth={() => {
          setAuthError(null);
          setAuthModalOpen(true);
        }}
        onLogout={() => void handleLogoutCustomer()}
        cartItemCount={cartItemCount}
        cartTotalMinor={cartTotalMinor}
        orderCount={customerOrders.length}
        onOpenCart={openCart}
      />

      {client?.mode === "bff" && (
        <p className="mx-auto max-w-6xl px-4 py-2 text-sm font-semibold" role="status">
          يصل طلبك إلى كاشير المطعم مباشرة. خدمة التوصيل لم تبدأ بعد، فلن يُوصَّل الطلب ولن يُطلب منك أي مبلغ.
        </p>
      )}
      {import.meta.env.PROD && client?.mode === "local" && (
        <p className="mx-auto max-w-6xl px-4 py-2 text-sm font-semibold" role="status">
          الطلبات محفوظة على جهازك فقط ولا تصل إلى المطعم حالياً.
        </p>
      )}

      {swUpdateReg && (
        <div
          role="status"
          className="mx-auto mt-3 flex max-w-6xl items-center justify-between gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white"
        >
          <span>يتوفر إصدار محدّث من تطبيق {brandConfig.nameAr}.</span>
          <button
            type="button"
            onClick={() => {
              swUpdateReg.waiting?.postMessage({ type: "SKIP_WAITING" });
              window.location.reload();
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1 text-slate-900"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>تحديث الآن</span>
          </button>
        </div>
      )}

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-5">
        {bootstrapError && !data ? (
          <div className="partner-surface rounded-3xl p-8 text-center">
            <h2 className="text-base font-bold">تعذّر تحميل المطاعم حالياً</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--p-text-secondary)" }}>
              {bootstrapError}
            </p>
            <button
              type="button"
              onClick={() => {
                if (client) void refreshBootstrap(client);
              }}
              className="partner-btn-primary mt-4 rounded-xl px-5 py-2.5 text-xs font-bold"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : activeScreen === "home" || activeScreen === "search" || activeScreen === "restaurants" ? (
          data && (
            <HomeView
              brand={brandConfig}
              restaurants={data.restaurants}
              catalogs={data.catalogs}
              promotions={data.promotions}
              selectedArea={selectedArea}
              initialSearchMode={activeScreen === "search"}
              onOpenRestaurant={handleOpenRestaurant}
              onOpenLocation={() => setLocationOpen(true)}
              onQuickSelectOffer={(tenantId, item) => {
                handleOpenRestaurant(tenantId);
                setDetailItem(item);
              }}
            />
          )
        ) : activeScreen === "restaurant" && activeRestaurant ? (
          <RestaurantDetailView
            restaurant={activeRestaurant}
            selectedBranchId={activeBranch?.branchId ?? selectedBranchId}
            catalog={activeCatalog}
            promotions={activePromotions}
            onBack={() => navigateTo("home")}
            onSelectBranch={(bId) => {
              setSelectedBranchId(bId);
              setCart([]);
              pendingReqIdRef.current = null;
            }}
            onSelectItem={(item) => setDetailItem(item)}
            onQuickAdd={(item) => handleAddToCart(item, [], 1)}
          />
        ) : activeScreen === "orders" ? (
          <OrderTracker
            brand={brandConfig}
            orders={customerOrders}
            busyOrderRef={busyOrderRef}
            isOnline={isOnline}
            onRefreshOrders={() => {
              if (client) void loadOrders(client, sessionToken);
            }}
            onCancelOrder={(ref) => void handleCancelOrder(ref)}
          />
        ) : (
          <ProfileView
            brand={brandConfig}
            customer={customer}
            addresses={addresses}
            selectedCity={selectedCity}
            selectedArea={selectedArea}
            orderCount={customerOrders.length}
            isOnline={isOnline}
            canInstall={pwaInstall.canPrompt}
            isInstalled={pwaInstall.isInstalled}
            onInstall={() => void handleInstallPwa()}
            onOpenAuth={() => {
              setAuthError(null);
              setAuthModalOpen(true);
            }}
            onLogout={() => void handleLogoutCustomer()}
            onUpdateProfile={handleUpdateProfile}
            onCreateAddress={handleCreateAddress}
            onSetDefaultAddress={handleSetDefaultAddress}
            onDeleteAddress={handleDeleteAddress}
            onOpenLocation={() => setLocationOpen(true)}
            onOpenOrders={() => navigateTo("orders")}
          />
        )}
      </main>

      {feedback && (
        <div
          key={feedback.text}
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`partner-toast fixed inset-x-4 z-[60] mx-auto flex max-w-md items-center gap-2 rounded-2xl border py-1.5 pe-1.5 ps-4 text-sm font-semibold shadow-lg ${
            feedback.kind === "error"
              ? "top-20 border-rose-300 bg-rose-50 text-rose-900"
              : "bottom-24 border-emerald-300 bg-emerald-50 text-emerald-950 md:bottom-8"
          }`}
        >
          <span className="min-w-0 flex-1 py-1.5">{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="إغلاق الرسالة"
            className="grid size-10 shrink-0 place-items-center rounded-xl hover:bg-black/5"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <BottomNav
        activeScreen={activeScreen}
        cartItemCount={cartItemCount}
        orderCount={customerOrders.length}
        onNavigate={navigateTo}
        onOpenCart={openCart}
      />

      <LocationModal
        isOpen={locationOpen}
        selectedArea={selectedArea}
        onApply={(area) => {
          setSelectedArea(area);
          write_json(location_key(brandKey), { city: SERVICE_CITY, area });
        }}
        onClose={() => setLocationOpen(false)}
      />

      <ItemDetailModal
        item={detailItem}
        promotions={activePromotions}
        branchId={activeBranch?.branchId ?? selectedBranchId}
        canOrderBranch={Boolean(activeBranch?.isActive && activeRestaurant?.isOpen !== false)}
        onAdd={(item, mods, qty) => handleAddToCart(item, mods, qty)}
        onClose={() => setDetailItem(null)}
      />

      <CartDrawer
        isOpen={cartOpen}
        isOnline={isOnline}
        restaurantNameAr={activeRestaurant?.nameAr ?? ""}
        branchNameAr={activeBranch?.branchNameAr ?? ""}
        branchId={activeBranch?.branchId ?? ""}
        deliveryFeeMinor={activeRestaurant?.deliveryFeeMinor ?? 0}
        customer={customer}
        addresses={addresses}
        deliveryAddress={deliveryAddress}
        onChangeDeliveryAddress={setDeliveryAddress}
        selections={cart}
        catalog={activeCatalog}
        promotions={activePromotions}
        isSubmitting={isSubmitting}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveLine={handleRemoveCartLine}
        onSubmitOrder={() => void handleSubmitOrder()}
        onClose={() => setCartOpen(false)}
      />

      <CustomerAuthModal
        isOpen={authModalOpen}
        brand={brandConfig}
        isBusy={authBusy}
        errorMessage={authError}
        onLogin={(input) => void handleLoginCustomer(input)}
        onRegister={(input) => void handleRegisterCustomer(input)}
        onClose={() => setAuthModalOpen(false)}
      />

      {iosGuideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={`تثبيت ${brandConfig.nameAr} على iPhone`}
        >
          <div className="partner-surface w-full max-w-sm space-y-3 rounded-3xl p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">تثبيت {brandConfig.nameAr} على جهازك</h2>
              <button type="button" onClick={() => setIosGuideOpen(false)} aria-label="إغلاق">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: "var(--p-text-secondary)" }}>
              في متصفح Safari اضغط على أيقونة المشاركة <Share className="inline h-3.5 w-3.5" aria-hidden="true" /> ثم
              اختر <strong>إضافة إلى الشاشة الرئيسية</strong>.
            </p>
            <button
              type="button"
              onClick={() => setIosGuideOpen(false)}
              className="partner-btn-primary w-full rounded-xl py-2.5 text-xs font-bold"
            >
              حسناً
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
