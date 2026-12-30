/**
 * Logos and dish photos of the seven Sanaa restaurants, under `/media/<slug>/`.
 *
 * Every picture is a real photograph or the restaurant's own logo. Where each one comes from
 * and its licence are in `docs/photo_sources.md` and, for customers, `/photo-credits.html`.
 */
export interface RestaurantMedia {
  readonly slug: string;
  /** False where the restaurant's own logo has not been found. Never stand in another picture. */
  readonly hasLogo: boolean;
  /** Dish name in the menu → photo file name. */
  readonly dishes: Readonly<Record<string, string>>;
}

export const RESTAURANT_MEDIA: Readonly<Record<string, RestaurantMedia>> = {
  "الشيباني جولدن": {
    slug: "sanaa-shaibani-golden",
    hasLogo: true,
    dishes: {
      "بروست دجاج": "chicken-broast",
      "أصابع سمك بروست": "fish-broast",
      "ربع بروست صدر": "breast-broast",
      "نفر شبس": "fries",
      "نفر ثومة": "garlic",
      "صوص": "sauce",
    },
  },
  "شواية الطازج": {
    slug: "sanaa-shawaya-altazaj",
    hasLogo: true,
    dishes: {
      "حبة دجاج شواية": "rotisserie-whole",
      "حبة دجاج فحم": "charcoal-whole",
      "ربع دجاج فحم": "charcoal-quarter",
      "نفر الرز": "rice",
      "نص دجاج شواية": "half-grill",
      "نص دجاج فحم": "half-coal",
    },
  },
  "باستري بايونير": {
    slug: "sanaa-pastry-pioneer",
    hasLogo: true,
    dishes: {
      "برجريتزا": "burger-pizza",
      "بيتزا رانش": "ranch-pizza",
      "زنجر": "zinger",
      "بروست قطعتين": "broast-two",
      "برجريتزا + زنجر": "combo-1",
      "بيتزا رانش + بروست قطعتين": "combo-2",
    },
  },
  "المذاق الراقي": {
    slug: "sanaa-almathaq-alraqi",
    hasLogo: true,
    dishes: {
      "بروست": "broast",
      "مضغوط": "madghoot",
      "دجاج مشوي": "grilled-chicken",
      "عصير مشكل": "mixed-juice",
      "دجاج فحم": "coal",
    },
  },
  "مطعم القلعة": {
    slug: "sanaa-castle",
    hasLogo: true,
    dishes: {
      "نصف زربيان دجاج": "chicken-zurbian",
      "زربيان لحم": "lamb-zurbian",
      "نصف دجاج محمر تندوري": "tandoori-half",
      "فتة بر": "wheat-fatta",
      "نصف زربيان دجاج + نصف دجاج محمر تندوري": "combo-1",
      "زربيان لحم + فتة بر": "combo-2",
    },
  },
  "مطعم حازم": {
    slug: "sanaa-hazem",
    hasLogo: true,
    dishes: {
      "شاورما عربي كبير": "shawarma-large",
      "شاورما عربي كبير بالجبن": "shawarma-cheese",
      "شاورما عربي وسط": "shawarma-medium",
      "تورتيلا فاهيتا": "fajita-tortilla",
      "شاورما عربي كبير + شاورما عربي وسط": "combo-1",
      "شاورما عربي كبير بالجبن + تورتيلا فاهيتا": "combo-2",
    },
  },
  "داونتاون": {
    slug: "sanaa-downtown",
    hasLogo: false,
    dishes: {
      "موهيتو بلو بيري": "blueberry-mojito",
      "موهيتو روز بيري": "roseberry-mojito",
      "موهيتو رمان": "pomegranate-mojito",
      "شبس بجبن الشيدر والهالبينو": "cheddar-fries",
      "آيس تي خوخ": "peach-tea",
      "مشروب غازي": "soda",
      "ماء": "water",
      "ليفت أب": "lift-up",
    },
  },
};
