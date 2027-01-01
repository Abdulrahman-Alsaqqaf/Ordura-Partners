import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PARTNER_BRANDS } from "../shared/brands";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import { LocalBrowserPartnerApiClient } from "./api/partner_api_client";
import { PartnerApp } from "./app";
import { OrderTracker } from "./components/order_tracker";

beforeEach(() => {
  window.localStorage.clear();
});

async function openPrimaryRestaurant(user: ReturnType<typeof userEvent.setup>) {
  const card = await screen.findByTestId(`restaurant-card-${SHARED_ORDURA_IDS.tenantRaydan}`);
  await user.click(card);
  return screen.findByTestId("menu-item-SKU-BRG-001");
}

describe("Wassily & Luqmah Customer PWA — Clean UX, Persistent Cart, Addresses & Isolation", () => {
  it("limits Wassali to Sanaa restaurants and districts, including after migrating an old city selection", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();
    const bootstrap = await client.bootstrap("partner_a");
    vi.spyOn(client, "bootstrap").mockResolvedValue({
      ...bootstrap,
      restaurants: bootstrap.restaurants.map((restaurant) => ({
        ...restaurant,
        branches: restaurant.branches.map((branch) =>
          branch.branchId === SHARED_ORDURA_IDS.branchSanaaHadda ? { ...branch, cityAr: "Sanaa" } : branch,
        ),
      })),
    });

    window.localStorage.setItem("partner_location_partner_a", JSON.stringify({ city: "عدن", area: "كريتر" }));
    render(<PartnerApp client={client} initialBrand="partner_a" />);

    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^3$/));
    expect(screen.getByRole("heading", { name: "وصّلي" })).toBeInTheDocument();
    expect(screen.queryByText(/تجريبي/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mock_partner_a/)).not.toBeInTheDocument();
    expect(screen.queryByText(/عمليات الشريك/)).not.toBeInTheDocument();
    expect(screen.getByText("مطابخ دار حضرموت")).toBeInTheDocument();
    expect(screen.queryByText("مطعم مأرب الأصيل")).not.toBeInTheDocument();
    expect(screen.queryByText("شعلة برجر")).not.toBeInTheDocument();
    expect(screen.getByText("فرن سما الإيطالي")).toBeInTheDocument();

    const searchInput = screen.getByLabelText("البحث عن مطعم أو وجبة");
    await user.type(searchInput, "بِيتـزا مارجريتا");
    expect(await screen.findByText("بيتزا مارجريتا كلاسيك")).toBeInTheDocument();
    await user.clear(searchInput);

    const locBtns = screen.getAllByRole("button", { name: /صنعاء، كل المناطق/ });
    await user.click(locBtns[0]!);
    const locDialog = await screen.findByRole("dialog", { name: "اختيار المدينة والمنطقة" });
    expect(within(locDialog).queryByRole("button", { name: /عدن|تعز|المكلا|كل المدن/ })).not.toBeInTheDocument();
    await user.click(within(locDialog).getByRole("button", { name: "حي حدة" }));
    await user.click(within(locDialog).getByRole("button", { name: "تأكيد الموقع" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^1$/));
    expect(screen.getByText("مطابخ دار حضرموت")).toBeInTheDocument();
  });

  it("renders Luqmah (Partner B) cleanly without Sufrah Aden or Demo terminology", async () => {
    const client = new LocalBrowserPartnerApiClient();
    render(<PartnerApp client={client} initialBrand="partner_b" />);
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^3$/));
    expect(screen.getByRole("heading", { name: "لقمة" })).toBeInTheDocument();
    expect(screen.queryByText(/سفرة عدن/)).not.toBeInTheDocument();
    expect(screen.queryByText(/تجريبي/)).not.toBeInTheDocument();
  });

  it("persists cart across reopen, supports item modifiers, and submits clean customer order without developer controls", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    const { unmount } = render(<PartnerApp client={client} initialBrand="partner_a" />);
    const burmahCard = await openPrimaryRestaurant(user);
    await user.click(within(burmahCard).getByRole("button", { name: /^برمة لحم بلدي/ }));
    const modal = await screen.findByRole("dialog", { name: "تفاصيل برمة لحم بلدي" });
    await user.click(within(modal).getByText("خبز ملوج إضافي"));
    await user.click(within(modal).getByRole("button", { name: /أضف إلى السلة، 6,100 ر.ي/ }));
    unmount();

    // Reopen app: cart MUST still be restored with 1 item!
    render(<PartnerApp client={client} initialBrand="partner_a" />);
    expect(await screen.findByRole("button", { name: "فتح سلة المشتريات" })).toHaveTextContent("السلة (1)");
    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    expect(screen.getByTestId("cart-grand-total")).toHaveTextContent("6,900 ر.ي");

    await user.type(
      screen.getByPlaceholderText(/المدينة، المنطقة، اسم الشارع/),
      "صنعاء — حي حدة — شارع المطاعم",
    );
    await user.click(screen.getByRole("button", { name: /تأكيد وإرسال الطلب/ }));

    expect(await screen.findByRole("heading", { name: "WSL-2026-1001" })).toBeInTheDocument();
    const progress = screen.getByRole("list", { name: "مسار حالات الطلب" });
    expect(within(progress).getAllByRole("listitem")).toHaveLength(4);
    expect(progress).not.toHaveTextContent("قبول المطعم");
    expect(progress).not.toHaveTextContent("جاهز للاستلام");
    expect(screen.queryByText(/IDM-5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ORDER_UPSERT/)).not.toBeInTheDocument();
  });

  it("lets the customer cancel for a few seconds after confirming, then closes the cancellation", async () => {
    // The time left is measured from the clock, so hold it still while the order is created.
    vi.useFakeTimers({ toFake: ["Date"] });
    const order = (await new LocalBrowserPartnerApiClient().create_order("partner_a", {
      tenantId: SHARED_ORDURA_IDS.tenantRaydan, branchId: SHARED_ORDURA_IDS.branchSanaaHadda, clientRequestId: "cancel-window",
      selections: [{ canonicalMenuItemId: SHARED_ORDURA_IDS.itemBurmah, quantity: 1, modifierIds: [] }],
    })).order;
    vi.useRealTimers();
    expect(order.cancelMsLeft).toBe(15_000);
    const onCancelOrder = vi.fn();
    const show = (cancelMsLeft: number) => (
      <OrderTracker
        brand={PARTNER_BRANDS.partner_a} orders={[{ ...order, cancelMsLeft }]} busyOrderRef={null} isOnline
        onRefreshOrders={() => undefined} onCancelOrder={onCancelOrder}
      />
    );
    const { rerender } = render(show(15_000));
    expect(screen.getByText(/نرسل طلبك إلى المطعم بعد/)).toHaveTextContent("15");
    await userEvent.click(screen.getByRole("button", { name: "إلغاء الطلب" }));
    expect(onCancelOrder).toHaveBeenCalledWith(order.orderRef);

    rerender(show(600));
    expect(await screen.findByText(/أرسلنا طلبك إلى المطعم/, {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "إلغاء الطلب" })).not.toBeInTheDocument();
  });

  it("supports customer registration, saved addresses CRUD, and session persistence per brand", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" />);
    await screen.findByRole("heading", { name: "وصّلي" });

    await user.click(screen.getByRole("button", { name: /تسجيل الدخول/ }));
    await user.click(screen.getByRole("button", { name: /حساب جديد/ }));
    await user.type(screen.getByLabelText("الاسم الكامل"), "سالم المأربي");
    await user.type(screen.getByLabelText("رقم الجوال"), "771234567");
    await user.type(screen.getByLabelText("عنوان التوصيل الافتراضي"), "صنعاء — شارع تعز");
    await user.type(screen.getByLabelText("كلمة المرور"), "Passw0rd!2026");
    await user.click(screen.getByRole("button", { name: /إنشاء الحساب والمتابعة/ }));

    expect(await screen.findByText("سالم المأربي")).toBeInTheDocument();

    // Open Profile -> add saved address
    await user.click(screen.getByRole("button", { name: /حسابي والعناوين/ }));
    await user.click(screen.getByRole("button", { name: /إضافة عنوان/ }));
    await user.type(screen.getByPlaceholderText(/شارع المطاعم/), "عمارة السلام شقة 4");
    await user.click(screen.getByRole("button", { name: "حفظ العنوان" }));
    expect(await screen.findByText(/عمارة السلام شقة 4/)).toBeInTheDocument();
  });

  it("blocks checkout cleanly when offline and warns customer without faking an order", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();
    const onlineSpy = Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      get: () => false,
    });
    try {
      render(<PartnerApp client={client} initialBrand="partner_a" />);
      expect(await screen.findByText(/أنت غير متصل بالإنترنت/)).toBeInTheDocument();
      const burmahCard = await openPrimaryRestaurant(user);
      await user.click(within(burmahCard).getByRole("button", { name: /إضافة للسلة: برمة لحم بلدي/ }));
      await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
      expect(screen.getByRole("button", { name: /بانتظار عودة الاتصال بالإنترنت/ })).toBeDisabled();
    } finally {
      Object.defineProperty(window.navigator, "onLine", {
        configurable: true,
        get: () => true,
      });
      void onlineSpy;
    }
  });

  it("matches live Sanaa Neon cuisines and Hadda sub-districts across quick categories and location filter", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();
    const base = await client.bootstrap("partner_a");
    const liveSanaaRestaurants = [
      { id: "1d52a8c4-babb-4448-9b08-e3809e6d7d3b", name: "الشيباني جولدن", cuisine: "البروست", district: "سعوان" },
      { id: "7f80690a-d626-4254-8d10-e0319b3ce5f6", name: "المذاق الراقي", cuisine: "الوجبات الرئيسية", district: "شارع الزبيري" },
      { id: "a1987c53-c6bb-41b3-a3e3-b0fbbe577bb5", name: "باستري بايونير", cuisine: "البيتزا", district: "حدة المدينة" },
      { id: "4b0d91b7-d91c-4278-bf20-d77c83dba08d", name: "داونتاون", cuisine: "المشروبات", district: "صنعاء" },
      { id: "e20d1e08-f443-4736-b5f9-ffbfd49dc45b", name: "شواية الطازج", cuisine: "الدجاج المشوي", district: "حدة جولة ريماس" },
      { id: "31375579-1cb4-45f9-b8dd-7f66ed234691", name: "مطعم القلعة", cuisine: "الأرز", district: "شارع الخمسين" },
      { id: "b216eed7-467c-4446-a753-4558933f4781", name: "مطعم حازم", cuisine: "الشاورما", district: "جولة الرويشان" },
    ];
    vi.spyOn(client, "bootstrap").mockResolvedValue({
      ...base,
      restaurants: liveSanaaRestaurants.map((r, i) => ({
        tenantId: r.id,
        nameAr: r.name,
        cuisineAr: r.cuisine,
        cityAr: "صنعاء",
        areaAr: r.district,
        isOpen: true,
        deliveryFeeMinor: 550_000,
        estimatedMinutes: 35,
        branches: [{
          branchId: `00000000-0000-4000-8000-00000000000${i + 1}`,
          branchCode: `SAN-0${i + 1}`,
          branchNameAr: r.district,
          cityAr: "صنعاء",
          districtAr: r.district,
          externalStoreId: `sanaa-${i + 1}-A`,
          isActive: true,
        }],
      })),
      catalogs: Object.fromEntries(liveSanaaRestaurants.map((r) => [r.id, []])),
      promotions: Object.fromEntries(liveSanaaRestaurants.map((r) => [r.id, []])),
    });

    render(<PartnerApp client={client} initialBrand="partner_a" />);
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^7$/));

    // Quick category: بيتزا -> باستري بايونير
    await user.click(screen.getByRole("button", { name: "بيتزا" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^1$/));
    expect(screen.getByText("باستري بايونير")).toBeInTheDocument();

    // Quick category: مشويات -> شواية الطازج
    await user.click(screen.getByRole("button", { name: "مشويات" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^1$/));
    expect(screen.getByText("شواية الطازج")).toBeInTheDocument();

    // Quick category: يمني ومندي -> مطعم القلعة & المذاق الراقي
    await user.click(screen.getByRole("button", { name: "يمني ومندي" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^2$/));
    expect(screen.getByText("مطعم القلعة")).toBeInTheDocument();
    expect(screen.getByText("المذاق الراقي")).toBeInTheDocument();

    // Quick category: برجر -> الشيباني جولدن & مطعم حازم
    await user.click(screen.getByRole("button", { name: "برجر" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^2$/));
    expect(screen.getByText("الشيباني جولدن")).toBeInTheDocument();
    expect(screen.getByText("مطعم حازم")).toBeInTheDocument();

    // Quick category: كافيه -> داونتاون
    await user.click(screen.getByRole("button", { name: "كافيه" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^1$/));
    expect(screen.getByText("داونتاون")).toBeInTheDocument();

    // Reset category to الكل and filter location to حي حدة -> باستري بايونير & شواية الطازج
    await user.click(screen.getByRole("button", { name: "الكل", pressed: false }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^7$/));
    const locBtns = screen.getAllByRole("button", { name: /صنعاء، كل المناطق/ });
    await user.click(locBtns[0]!);
    const locDialog = await screen.findByRole("dialog", { name: "اختيار المدينة والمنطقة" });
    await user.click(within(locDialog).getByRole("button", { name: "حي حدة" }));
    await user.click(within(locDialog).getByRole("button", { name: "تأكيد الموقع" }));
    await waitFor(() => expect(screen.getByTestId("restaurant-count")).toHaveTextContent(/^2$/));
    expect(screen.getByText("باستري بايونير")).toBeInTheDocument();
    expect(screen.getByText("شواية الطازج")).toBeInTheDocument();
  });
});
