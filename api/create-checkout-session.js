"use strict";

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY;
  if (!stripeSecret) {
    return res.status(500).json({ error: "Stripe is not configured on this deployment." });
  }

  try {
    const body = typeof req.body === "object" && req.body ? req.body : {};
    const params = new URLSearchParams();
    params.set("mode", "subscription");
    params.set("success_url", "https://theleadflow.vercel.app/?checkout=success#pricing");
    params.set("cancel_url", "https://theleadflow.vercel.app/?checkout=cancel#pricing");
    params.set("line_items[0][price]", "price_1UqiRiK2jC8hz07h81GIraf3");
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[1][price]", "price_1UqiU5K2jC8hz07hw5ZpCJxI");
    params.set("line_items[1][quantity]", "1");
    params.set("billing_address_collection", "required");
    params.set("allow_promotion_codes", "true");

    if (typeof body.email === "string" && body.email.trim()) {
      params.set("customer_email", body.email.trim());
    }

    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${stripeSecret}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params.toString()
    });

    const session = await stripeResponse.json();

    if (!stripeResponse.ok) {
      console.error("Stripe Checkout session creation failed:", session);
      return res.status(502).json({
        error: session.error?.message || "Stripe could not create the checkout session."
      });
    }

    return res.status(200).json({ url: session.url });
  } catch (error) {
    console.error("Checkout endpoint error:", error);
    return res.status(500).json({ error: "Unable to start checkout." });
  }
};