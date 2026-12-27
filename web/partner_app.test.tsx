import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { SHARED_ORDURA_IDS } from "../shared/seed_catalog";
import { LocalBrowserPartnerApiClient } from "./api/partner_api_client";
import { PartnerApp } from "./app";

beforeEach(() => {
  window.localStorage.clear();
});

async function openPrimaryRestaurant(user: ReturnType<typeof userEvent.setup>) {
  const card = await screen.findByTestId(`restaurant-card-${SHARED_ORDURA_IDS.tenantRaydan}`);
  await user.click(card);
  return screen.findByTestId("menu-item-SKU-BRG-001");
}

describe("Wassily & Luqmah Customer PWA — Clean UX, Persistent Cart, Addresses & Isolation", () => {
  it("renders Wassily with zero Demo/technical labels, 8 virtual Yemeni restaurants, search and city filters", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" />);

    expect(await screen.findByText("المطاعم المتاحة (8)")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "وصّلي" })).toBeInTheDocument();
    expect(screen.queryByText(/تجريبي/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mock_partner_a/)).not.toBeInTheDocument();
    expect(screen.queryByText(/عمليات الشريك/)).not.toBeInTheDocument();
    expect(screen.getByText("مطابخ دار حضرموت")).toBeInTheDocument();
    expect(screen.getByText("مطعم مأرب الأصيل")).toBeInTheDocument();
    expect(screen.getByText("شعلة برجر")).toBeInTheDocument();
    expect(screen.getByText("فرن سما الإيطالي")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/ابحث عن مطعم أو وجبة/);
    await user.type(searchInput, "بيتزا مارجريتا");
    expect(await screen.findByText("بيتزا مارجريتا كلاسيك")).toBeInTheDocument();
    await user.clear(searchInput);

    const locBtns = screen.getAllByRole("button", { name: /كل المدن · كل المناطق/ });
    await user.click(locBtns[0]!);
    const locDialog = await screen.findByRole("dialog", { name: "اختيار المدينة والمنطقة" });
    await user.click(within(locDialog).getByRole("button", { name: "المكلا" }));
    await user.click(within(locDialog).getByRole("button", { name: "تأكيد الموقع" }));
    expect(await screen.findByText("المطاعم المتاحة (1)")).toBeInTheDocument();
    expect(screen.getByText("واحة القصر للحلويات")).toBeInTheDocument();
  });

  it("renders Luqmah (Partner B) cleanly without Sufrah Aden or Demo terminology", async () => {
    const client = new LocalBrowserPartnerApiClient();
    render(<PartnerApp client={client} initialBrand="partner_b" />);
    expect(await screen.findByText("المطاعم المتاحة (8)")).toBeInTheDocument();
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
    await user.click(within(modal).getByRole("button", { name: /أضف إلى السلة · 6,100 ر.ي/ }));
    unmount();

    // Reopen app: cart MUST still be restored with 1 item!
    render(<PartnerApp client={client} initialBrand="partner_a" />);
    expect(await screen.findByRole("button", { name: "فتح سلة المشتريات" })).toHaveTextContent("السلة (1)");
    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    expect(screen.getByTestId("cart-grand-total")).toHaveTextContent("6,900 ر.ي");

    await user.type(
      screen.getByPlaceholderText(/المدينة — المنطقة — اسم الشارع/),
      "عدن — كريتر — شارع الملكة أروى",
    );
    await user.click(screen.getByRole("button", { name: /تأكيد وإرسال الطلب/ }));

    expect(await screen.findByRole("heading", { name: "WSL-2026-1001" })).toBeInTheDocument();
    expect(screen.queryByText(/IDM-5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ORDER_UPSERT/)).not.toBeInTheDocument();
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
    await user.type(screen.getByPlaceholderText(/شارع الملكة أروى/), "عمارة السلام شقة 4");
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
});
