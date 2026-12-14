import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const MEAL_LABELS: Record<string, { title: string; body: string }> = {
  colazione: {
    title: "Promemoria Colazione",
    body: "Ricordati di annotare cosa hai mangiato a colazione, sintomi, umore e contesto."
  },
  pranzo: {
    title: "Promemoria Pranzo",
    body: "Ricordati di annotare cosa hai mangiato a pranzo, sintomi, umore e contesto."
  },
  cena: {
    title: "Promemoria Cena",
    body: "Ricordati di annotare cosa hai mangiato a cena, sintomi, umore e contesto."
  }
};

function getLocalDateAndTime(timeZone: string): { date: string; hhmm: string } {
  const now = new Date();
  let tz = timeZone || "Europe/Rome";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now);
  } catch {
    tz = "Europe/Rome";
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  return {
    date: `${map.year}-${map.month}-${map.day}`,
    hhmm: `${map.hour}:${map.minute}`
  };
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Legge configurazione push da env o dalla tabella protetta app_push_config (solo service_role)
  const { data: pushCfg } = await supabase
    .from("app_push_config")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  const cronSecret = Deno.env.get("CRON_SECRET") || pushCfg?.cron_secret || "";
  if (cronSecret) {
    const provided = req.headers.get("x-cron-secret");
    if (provided !== cronSecret) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" }
      });
    }
  }

  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY") || pushCfg?.vapid_public_key;
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY") || pushCfg?.vapid_private_key;
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") || pushCfg?.vapid_subject || "mailto:remembermeal@example.com";
  const appUrl = Deno.env.get("APP_URL") || pushCfg?.app_url || "./";

  if (!vapidPublic || !vapidPrivate) {
    return new Response(JSON.stringify({ error: "Missing VAPID keys" }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }

  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);

  const { data: settingsList, error: settingsErr } = await supabase
    .from("notification_settings")
    .select("*");

  if (settingsErr) {
    return new Response(JSON.stringify({ error: settingsErr.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }

  let sentCount = 0;

  for (const s of settingsList || []) {
    const { date, hhmm } = getLocalDateAndTime(s.timezone);
    const dueMeals: string[] = [];

    if (s.colazione_enabled && (s.colazione_time || "").slice(0, 5) === hhmm) dueMeals.push("colazione");
    if (s.pranzo_enabled && (s.pranzo_time || "").slice(0, 5) === hhmm) dueMeals.push("pranzo");
    if (s.cena_enabled && (s.cena_time || "").slice(0, 5) === hhmm) dueMeals.push("cena");

    if (dueMeals.length === 0) continue;

    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("*")
      .eq("user_id", s.user_id);

    if (!subs || subs.length === 0) continue;

    for (const meal of dueMeals) {
      const { error: logErr } = await supabase
        .from("notification_logs")
        .insert({ user_id: s.user_id, sent_date: date, meal_type: meal });

      if (logErr) continue;

      const copy = MEAL_LABELS[meal];
      const payload = JSON.stringify({
        title: copy.title,
        body: copy.body,
        meal,
        url: appUrl
      });

      for (const sub of subs) {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth }
            },
            payload
          );
          sentCount++;
        } catch (pushErr: unknown) {
          const statusCode = (pushErr as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await supabase.from("push_subscriptions").delete().eq("id", sub.id);
          }
        }
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, sent: sentCount }), {
    headers: { "Content-Type": "application/json" }
  });
});
