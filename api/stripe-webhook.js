
"use strict";

const crypto = require("crypto");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).send("Method not allowed");
  }

  try {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }

    const rawBody = Buffer.concat(chunks);
    const signature = req.headers["stripe-signature"];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!signature || !webhookSecret) {
      return res.status(400).send("Missing webhook configuration");
    }

    const timestampMatch = signature.match(/(?:^|,)t=(\d+)/);
    const signatures = [...signature.matchAll(/(?:^|,)v1=([a-f0-9]+)/g)]
      .map(match => match[1]);

    if (!timestampMatch || !signatures.length) {
      return res.status(400).send("Invalid signature");
    }

    const timestamp = Number(timestampMatch[1]);

    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(`${timestamp}.${rawBody.toString("utf8")}`)
      .digest();

    const valid = signatures.some(value => {
      const candidate = Buffer.from(value, "hex");
      return candidate.length === expected.length &&
        crypto.timingSafeEqual(candidate, expected);
    });

    if (!valid || Math.abs(Date.now() / 1000 - timestamp) > 300) {
      return res.status(400).send("Signature verification failed");
    }

    const event = JSON.parse(rawBody.toString("utf8"));

    const supportedEvents = [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded"
    ];

    if (!supportedEvents.includes(event.type)) {
      return res.status(200).json({ received: true });
    }

    const session = event.data.object;

    if (session.payment_status !== "paid") {
      return res.status(200).json({
        received: true,
        skipped: "Payment not completed"
      });
    }

    const email =
      session.customer_details?.email ||
      session.customer_email;

    if (!email) {
      return res.status(400).send("Customer email missing");
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    const dashboardUrl = process.env.DASHBOARD_URL;

    if (!supabaseUrl || !supabaseKey || !dashboardUrl) {
      return res.status(500).send("Missing environment variables");
    }

    const inviteUrl = new URL("/auth/v1/invite", supabaseUrl);
    inviteUrl.searchParams.set("redirect_to", dashboardUrl);

    const inviteResponse = await fetch(inviteUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`
      },
      body: JSON.stringify({
        email,
        data: {
          stripe_checkout_session_id: session.id
        }
      })
    });

    const inviteResult = await inviteResponse.json();

    if (!inviteResponse.ok) {
      const message = JSON.stringify(inviteResult).toLowerCase();

      if (
        message.includes("already") ||
        message.includes("registered") ||
        message.includes("exists")
      ) {
        return res.status(200).json({
          received: true,
          note: "Customer account already exists"
        });
      }

      console.error("Supabase invitation failed:", inviteResult);

      return res.status(500).send("Invitation failed");
    }

    return res.status(200).json({
      received: true,
      invitationSent: true
    });

  } catch (error) {
    console.error("Webhook error:", error);
    return res.status(500).send("Webhook processing failed");
  }
};

module.exports.config = {
  api: {
    bodyParser: false
  }
};
