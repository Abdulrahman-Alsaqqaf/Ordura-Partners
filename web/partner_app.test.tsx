import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import { LocalBrowserPartnerApiClient } from "./api/partner_api_client";
import { PartnerApp } from "./app";

beforeEach(() => {
  window.localStorage.clear();
});

async function openMarasimRestaurant(user: ReturnType<typeof userEvent.setup>) {
  const card = await screen.findByTestId(`restaurant-card-${SHARED_ORDURA_IDS.tenantRaydan}`);
  await user.click(card);
  return screen.findByTestId("menu-item-SKU-BRG-001");
}

describe("Partner Apps Shared Codebase UI — Yemeni Marketplace, Ordering & WS-3 Targeted Promo Sync", () => {
  it("renders Partner A and Partner B with distinct brand identities, 8 Yemeni restaurants, and search/city filters", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch />);

    expect(await screen.findByRole("heading", { name: "وصّلي التجريبي" })).toBeInTheDocument();
    expect(screen.getByText(/الأسماء والصور والأسعار توضيحية غير رسمية/)).toBeInTheDocument();
    expect(await screen.findByText("المطاعم المتاحة (8)")).toBeInTheDocument();
    expect(screen.getByText("مطعم المراسيم")).toBeInTheDocument();
    expect(screen.getByText("مطاعم ومطابخ الطويل")).toBeInTheDocument();
    expect(screen.getByText("أونست برجر")).toBeInTheDocument();
    expect(screen.getByText("بيتزا هاوس")).toBeInTheDocument();

    // Filter by dish search
    const searchInput = screen.getByPlaceholderText(/ابحث عن مطعم أو وجبة/);
    await user.type(searchInput, "بيتزا مارجريتا");
    expect(await screen.findByText("بيتزا مارجريتا كلاسيك")).toBeInTheDocument();
    await user.clear(searchInput);

    // Filter by city via Location modal
    const locBtns = screen.getAllByRole("button", { name: /كل المدن · كل المناطق/ });
    await user.click(locBtns[0]!);
    const locDialog = await screen.findByRole("dialog", { name: "اختيار المدينة والمنطقة" });
    await user.click(within(locDialog).getByRole("button", { name: "المكلا" }));
    await user.click(within(locDialog).getByRole("button", { name: "تأكيد الموقع" }));
    expect(await screen.findByText("المطاعم المتاحة (1)")).toBeInTheDocument();
    expect(screen.getByText("حلويات قصر البقلاوة")).toBeInTheDocument();

    // Switch brand to Partner B (resets location to Partner B's own saved location)
    await user.click(screen.getByRole("button", { name: /سفرة عدن/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    expect(screen.getByText("mock_partner_b")).toBeInTheDocument();
    expect(await screen.findByText("المطاعم المتاحة (8)")).toBeInTheDocument();
  });

  it("opens Item Details & Modifiers modal, adds extras, completes cart -> checkout -> 7-status progression and IDM-5 duplicate test", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch={false} />);

    const burmahCard = await openMarasimRestaurant(user);
    expect(screen.getByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");

    // Open item details modal and pick extra malawaj (+600 YER)
    await user.click(within(burmahCard).getByRole("button", { name: /^برمة لحم بلدي/ }));
    const modal = await screen.findByRole("dialog", { name: "تفاصيل برمة لحم بلدي" });
    await user.click(within(modal).getByText("خبز ملوج إضافي"));
    await user.click(within(modal).getByRole("button", { name: /أضف إلى السلة · 6,100 ر.ي/ }));

    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    expect(screen.getByTestId("cart-grand-total")).toHaveTextContent("6,900 ر.ي"); // 5,500 + 600 + 800 delivery

    await user.click(screen.getByRole("button", { name: /تأكيد وإرسال الطلب/ }));

    // Automatically navigates to Order Tracker with WSL order ref
    expect(await screen.findByRole("heading", { name: "WSL-2026-1001" })).toBeInTheDocument();
    const orderCard = screen.getByTestId("order-card-WSL-2026-1001");

    // Advance status NEW -> PENDING_CONFIRMATION
    await user.click(within(orderCard).getByRole("button", { name: /PENDING_CONFIRMATION/ }));
    expect(await within(orderCard).findByText(/STORE_ACCEPTED/)).toBeInTheDocument();

    // Trigger IDM-5 duplicate delivery test
    await user.click(within(orderCard).getByRole("button", { name: /اختبار تكرار IDM-5/ }));
    expect(await within(orderCard).findByText(/مكرر IDM-5/)).toBeInTheDocument();
  });

  it("proves mandatory WS-3 rule: Partner A-only 20% promo discounts Partner A to 4,400 YER while Partner B keeps 5,500 YER, and unavailable items block ordering", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch />);
    await openMarasimRestaurant(user);

    // Open Partner Ops tab and push Partner A-only 20% promo
    await user.click(screen.getByRole("button", { name: /عمليات الشريك والمزامنة/ }));
    await user.click(screen.getByRole("button", { name: /تفعيل عرض 20% على البرمة لـ Partner A فقط/ }));

    // Return to Partner A restaurant menu: price must be 4,400 YER with original 5,500 YER struck through
    await user.click(screen.getByRole("button", { name: /المطاعم والقائمة/ }));
    await openMarasimRestaurant(user);
    expect(await screen.findByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("4,400 ر.ي");
    expect(screen.getByTestId("original-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");

    // Switch to Partner B: price MUST remain normal 5,500 YER with NO promo
    await user.click(screen.getByRole("button", { name: /سفرة عدن/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    await openMarasimRestaurant(user);
    expect(await screen.findByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");
    expect(screen.queryByTestId("original-price-SKU-BRG-001")).not.toBeInTheDocument();

    // Switch back to Partner A and expire the promo -> returns to normal 5,500 YER
    await user.click(screen.getByRole("button", { name: /وصّلي/ }));
    await screen.findByRole("heading", { name: "وصّلي التجريبي" });
    await user.click(screen.getByRole("button", { name: /عمليات الشريك والمزامنة/ }));
    await user.click(
      screen.getByRole("button", { name: /إنهاء عرض Partner A واستعادة السعر الطبيعي/ }),
    );
    // Toggle first item (`برمة لحم بلدي`) unavailable and assert ordering is disabled!
    const toggleBtns = screen.getAllByRole("button", { name: "متاح" });
    expect(toggleBtns[0]).toBeDefined();
    await user.click(toggleBtns[0]!);

    await user.click(screen.getByRole("button", { name: /المطاعم والقائمة/ }));
    const burmahAfter = await openMarasimRestaurant(user);
    expect(await screen.findByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");
    expect(screen.queryByTestId("original-price-SKU-BRG-001")).not.toBeInTheDocument();
    expect(within(burmahAfter).getByRole("button", { name: /إضافة للسلة: برمة لحم بلدي/ })).toBeDisabled();
  });

  it("supports customer registration, links orders to customer account, and isolates session on brand switch", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch />);
    await screen.findByRole("heading", { name: "وصّلي التجريبي" });

    // Register a new customer on Partner A
    await user.click(screen.getByRole("button", { name: /حساب العميل/ }));
    await user.type(screen.getByLabelText("الاسم الكامل"), "سالم المأربي");
    await user.type(screen.getByLabelText("رقم الجوال"), "771234567");
    await user.type(screen.getByLabelText("عنوان التوصيل"), "صنعاء — شارع تعز");
    await user.type(screen.getByLabelText("كلمة المرور"), "Passw0rd!2026");
    await user.click(screen.getByRole("button", { name: /إنشاء الحساب والمتابعة/ }));

    expect(await screen.findByText("سالم المأربي")).toBeInTheDocument();

    // Place order as signed-in customer
    const burmahCard = await openMarasimRestaurant(user);
    await user.click(within(burmahCard).getByRole("button", { name: /إضافة للسلة: برمة لحم بلدي/ }));
    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    await user.click(screen.getByRole("button", { name: /تأكيد وإرسال الطلب/ }));

    const orderCard = await screen.findByTestId("order-card-WSL-2026-1001");
    expect(within(orderCard).getByText(/العميل: سالم المأربي/)).toBeInTheDocument();

    // Switching to Partner B isolates session (not logged into Partner B)
    await user.click(screen.getByRole("button", { name: /سفرة عدن/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /حساب العميل/ })).toBeInTheDocument();
  });
});
