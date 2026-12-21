/**
 * Rule-based, explainable diet planner (Indian meal patterns).
 * Guidance sources: AHA Diet & Lifestyle Recommendations; DASH eating plan (NHLBI);
 * WHO salt (<5 g/day) guidance; ICMR-NIN Dietary Guidelines for Indians (2024).
 * It is general preventive guidance, not medical nutrition therapy.
 */

const ACTIVITY_FACTOR = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };

function calories(p) {
  const age = p.age ?? 40;
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * age + (p.gender === "female" ? -161 : 5); // Mifflin-St Jeor
  let tdee = base * (ACTIVITY_FACTOR[p.activityLevel] || 1.375);
  const reasons = [];
  if (p.bmi >= 25) {
    tdee -= 500;
    reasons.push(`BMI ${p.bmi} is above 25, so the plan has a gentle ~500 kcal/day deficit.`);
  } else if (p.bmi && p.bmi < 18.5) {
    tdee += 300;
    reasons.push(`BMI ${p.bmi} is below 18.5, so the plan adds ~300 kcal/day.`);
  }
  const floor = p.gender === "female" ? 1200 : 1500;
  return { kcal: Math.round(Math.max(tdee, floor) / 50) * 50, reasons };
}

const MEALS = {
  vegetarian: {
    breakfast: ["Vegetable oats upma or millet (ragi/jowar) dosa", "1 bowl sambar or green chutney", "1 cup low-fat milk or curd"],
    snack1: ["1 fruit (guava, apple, orange or papaya)", "A small handful (20-25 g) unsalted almonds/walnuts"],
    lunch: ["2 multigrain/jowar rotis or 1 cup brown/hand-pounded rice", "1 bowl dal or rajma/chana", "Half plate sabzi (non-fried)", "Salad: cucumber, carrot, tomato", "1 bowl curd"],
    snack2: ["Roasted chana or sprouts chaat (no added salt)", "Green tea or buttermilk (no salt)"],
    dinner: ["Vegetable khichdi with moong dal, or 2 rotis", "Paneer/tofu bhurji (little oil) or dal", "Stir-fried or steamed vegetables"],
  },
  eggetarian: {
    breakfast: ["2 egg-white + 1 whole egg omelette with vegetables", "2 slices whole-wheat toast or 1 millet roti", "1 fruit"],
  },
  non_vegetarian: {
    lunch: ["2 multigrain rotis or 1 cup brown rice", "Grilled/curry fish (rohu, sardine, mackerel) or skinless chicken (~100 g), little oil", "Half plate sabzi", "Salad", "1 bowl curd"],
  },
  vegan: {
    breakfast: ["Vegetable poha or millet dosa", "Soy milk or peanut chutney", "1 fruit"],
    lunch: ["2 multigrain rotis or 1 cup brown rice", "1 bowl dal or chana", "Half plate sabzi", "Salad"],
    dinner: ["Vegetable khichdi or 2 rotis", "Tofu bhurji (little oil)", "Stir-fried vegetables"],
  },
};

function pick(pref, slot) {
  return (MEALS[pref] && MEALS[pref][slot]) || MEALS.vegetarian[slot];
}

function buildDietPlan(profile, latestRisk) {
  const p = profile;
  const { kcal, reasons } = calories(p);
  const highBp = (p.systolicBp ?? 0) >= 130 || (p.diastolicBp ?? 0) >= 80;
  const highChol = (p.totalCholesterol ?? 0) >= 200;
  const highSugar = (p.fastingGlucose ?? 0) >= 100 || p.medicalRestrictions?.includes("diabetes");
  const sodiumLimitMg = highBp ? 1500 : 2000;

  if (highBp) reasons.push(`Blood pressure ${p.systolicBp}/${p.diastolicBp} is above 130/80, so sodium is limited to 1500 mg/day (DASH approach).`);
  else reasons.push("Sodium target is under 2000 mg/day (about 5 g salt, WHO guidance).");
  if (highChol) reasons.push(`Total cholesterol ${p.totalCholesterol} mg/dL is 200 or more, so saturated fat is kept low and soluble fibre is added.`);
  if (highSugar) reasons.push("Fasting glucose is raised or you have diabetes, so refined carbs and sweets are limited and portions spread across the day.");
  if (latestRisk?.riskCategory === "high") reasons.push("Your latest risk estimate was high. Please review this plan with your doctor or a dietitian.");

  const pref = p.dietPreference || "vegetarian";
  const meals = [
    { time: "07:00", name: "Early morning", items: ["1 glass warm water", "4-5 soaked almonds"], note: "" },
    { time: "08:00", name: "Breakfast", items: pick(pref, "breakfast"), note: "Use under 1 tsp oil." },
    { time: "11:00", name: "Mid-morning", items: pick(pref, "snack1"), note: highSugar ? "Choose low-GI fruit like guava or apple." : "" },
    { time: "13:30", name: "Lunch", items: pick(pref, "lunch"), note: "Fill half the plate with vegetables." },
    { time: "17:00", name: "Evening snack", items: pick(pref, "snack2"), note: "Avoid fried namkeen and biscuits." },
    { time: "20:00", name: "Dinner", items: pick(pref, "dinner"), note: "Eat at least 2 hours before sleep." },
  ];

  const recommendedFoods = [
    { group: "Whole grains & millets", items: ["Oats", "Ragi", "Jowar", "Bajra", "Brown or hand-pounded rice", "Whole-wheat atta"] },
    { group: "Pulses & legumes", items: ["Moong", "Masoor", "Chana", "Rajma", "Sprouts"] },
    { group: "Vegetables & fruits", items: ["Leafy greens (palak, methi)", "Gourds", "Carrot", "Beans", "Guava", "Apple", "Orange", "Papaya"] },
    { group: "Healthy fats", items: ["Walnuts", "Almonds", "Flaxseed", "Mustard/groundnut/rice-bran oil in small amounts"] },
    ...(pref === "non_vegetarian" ? [{ group: "Protein", items: ["Fish twice a week (sardine, mackerel, rohu)", "Skinless chicken"] }] : []),
    { group: "Dairy (low-fat)", items: ["Toned or skimmed milk", "Curd", "Buttermilk without salt"] },
  ];

  const limitFoods = [
    { item: "Added salt, pickles, papad, chutney powders, sauces", reason: "High sodium raises blood pressure" },
    { item: "Fried snacks (samosa, pakora, chips, namkeen)", reason: "Trans and saturated fats" },
    { item: "Vanaspati, excess ghee, butter, coconut oil", reason: "Saturated/trans fat raises LDL cholesterol" },
    { item: "Sugary drinks, sweets, bakery items", reason: "Added sugar and refined flour (maida)" },
    { item: "Red and processed meat (sausages, salami)", reason: "Linked to higher heart disease risk" },
    { item: "Instant noodles, packaged soups, ready meals", reason: "Very high sodium" },
  ];
  if (highSugar) limitFoods.push({ item: "White rice in large portions, white bread, fruit juices", reason: "Raise blood sugar quickly" });
  if (p.alcohol && p.alcohol !== "none") limitFoods.push({ item: "Alcohol", reason: "Raises blood pressure and triglycerides; ask your doctor what is safe for you" });

  const tips = [
    "Read labels: choose products with under 120 mg sodium per 100 g.",
    "Cook with herbs, lemon, garlic and spices instead of extra salt.",
    "Aim for at least 400 g of vegetables and fruits a day (about 5 portions).",
    "Drink water through the day unless your doctor has limited your fluids.",
  ];
  if (p.smoking === "current") tips.push("Quitting smoking is the single biggest step for your heart. Free help: National Tobacco Quitline 1800-112-356.");

  return {
    calorieTarget: kcal,
    sodiumLimitMg,
    basis: {
      reasons,
      snapshot: { age: p.age, gender: p.gender, bmi: p.bmi, bp: p.systolicBp ? `${p.systolicBp}/${p.diastolicBp}` : null, cholesterol: p.totalCholesterol, glucose: p.fastingGlucose, dietPreference: pref },
    },
    meals,
    recommendedFoods,
    limitFoods,
    tips,
  };
}

module.exports = { buildDietPlan };
