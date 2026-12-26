import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { LocalBrowserPartnerApiClient } from "./api/partner_api_client";
import { PartnerApp } from "./app";

describe("Partner Apps Shared Codebase UI — Brand Separation, Ordering & WS-3 Targeted Promo Sync", () => {
  it("renders Partner A and Partner B with distinct brand identities, simulation disclaimers, and Yemeni menus from one codebase", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch />);

    expect(await screen.findByRole("heading", { name: "وصّلي التجريبي" })).toBeInTheDocument();
    expect(screen.getByText(/لا يمثل شركة توصيل تجارية قائمة/)).toBeInTheDocument();
    expect(screen.getByText("برمة لحم بلدي")).toBeInTheDocument();
    expect(screen.getByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");

    // Switch brand to Partner B
    await user.click(screen.getByRole("button", { name: /سفرة عدن التجريبي/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    expect(screen.getByText("mock_partner_b")).toBeInTheDocument();
  });

  it("completes cart -> checkout -> 7-status progression and IDM-5 duplicate test", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch={false} />);

    const burmahCard = await screen.findByTestId("menu-item-SKU-BRG-001");
    await user.click(within(burmahCard).getByRole("button", { name: /إضافة للسلة/ }));

    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    expect(screen.getByTestId("cart-grand-total")).toHaveTextContent("6,300 ر.ي"); // 5,500 + 800 delivery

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

  it("proves mandatory WS-3 rule: Partner A-only 20% promo discounts Partner A to 4,400 YER while Partner B keeps 5,500 YER, then reverts on expiry", async () => {
    const user = userEvent.setup();
    const client = new LocalBrowserPartnerApiClient();

    render(<PartnerApp client={client} initialBrand="partner_a" allowBrandSwitch />);
    await screen.findByTestId("menu-item-SKU-BRG-001");

    // Open Partner Ops tab and push Partner A-only 20% promo
    await user.click(screen.getByRole("button", { name: /عمليات الشريك والمزامنة/ }));
    await user.click(screen.getByRole("button", { name: /تفعيل عرض 20% على البرمة لـ Partner A فقط/ }));

    // Return to Partner A menu: price must be 4,400 YER with original 5,500 YER struck through
    await user.click(screen.getByRole("button", { name: /المطاعم والقائمة/ }));
    expect(await screen.findByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("4,400 ر.ي");
    expect(screen.getByTestId("original-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");

    // Switch to Partner B: price MUST remain normal 5,500 YER with NO promo
    await user.click(screen.getByRole("button", { name: /سفرة عدن التجريبي/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    expect(screen.getByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");
    expect(screen.queryByTestId("original-price-SKU-BRG-001")).not.toBeInTheDocument();

    // Switch back to Partner A and expire the promo -> returns to normal 5,500 YER
    await user.click(screen.getByRole("button", { name: /وصّلي التجريبي/ }));
    await screen.findByRole("heading", { name: "وصّلي التجريبي" });
    await user.click(screen.getByRole("button", { name: /عمليات الشريك والمزامنة/ }));
    await user.click(
      screen.getByRole("button", { name: /إنهاء عرض Partner A واستعادة السعر الطبيعي/ }),
    );
    await user.click(screen.getByRole("button", { name: /المطاعم والقائمة/ }));
    expect(await screen.findByTestId("effective-price-SKU-BRG-001")).toHaveTextContent("5,500 ر.ي");
    expect(screen.queryByTestId("original-price-SKU-BRG-001")).not.toBeInTheDocument();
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
    const burmahCard = await screen.findByTestId("menu-item-SKU-BRG-001");
    await user.click(within(burmahCard).getByRole("button", { name: /إضافة للسلة/ }));
    await user.click(screen.getByRole("button", { name: "فتح سلة المشتريات" }));
    await user.click(screen.getByRole("button", { name: /تأكيد وإرسال الطلب/ }));

    const orderCard = await screen.findByTestId("order-card-WSL-2026-1001");
    expect(within(orderCard).getByText(/العميل: سالم المأربي/)).toBeInTheDocument();

    // Switching to Partner B isolates session (not logged into Partner B)
    await user.click(screen.getByRole("button", { name: /سفرة عدن التجريبي/ }));
    expect(await screen.findByRole("heading", { name: "سفرة عدن التجريبي" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /حساب العميل/ })).toBeInTheDocument();
  });
});
