import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/database.types";
import { Panel, Field, Badge, Empty } from "@/components/ui";
import { nf, dateTime, phoneDisplay } from "@/lib/format";
import { publicOrigin } from "@/lib/public-url";
import { twilioConfig } from "@/lib/twilio";

export const metadata = { title: "Settings — Paradox" };
export const dynamic = "force-dynamic";

async function saveSetting(formData: FormData) {
  "use server";
  const key = String(formData.get("key") ?? "");
  const raw = String(formData.get("value") ?? "").trim();
  if (!key || !raw) return;

  const supabase = await createClient();
  // app_settings.value is jsonb. A bare number must be stored as a number, not
  // as the string "120", or the SQL cast in dial_precheck fails.
  let value: Json = raw;
  if (/^-?\d+(\.\d+)?$/.test(raw)) value = Number(raw);
  else {
    try {
      value = JSON.parse(raw) as Json;
    } catch {
      value = raw;
    }
  }

  await supabase.from("app_settings").update({ value }).eq("key", key);
  revalidatePath("/settings");
}

export default async function SettingsPage() {
  const supabase = await createClient();
  const cfg = twilioConfig();
  const origin = publicOrigin();

  const [settingsRes, agentsRes, dncRes, countsRes] = await Promise.all([
    supabase.from("app_settings").select("key, value, updated_at").order("key"),
    supabase.from("agents").select("id, email, full_name, role, daily_call_target, is_active"),
    supabase
      .from("do_not_call")
      .select("id, phone, business_name, reason, added_at")
      .order("added_at", { ascending: false })
      .limit(50),
    supabase.from("v_dashboard_counts").select("*").single(),
  ]);

  const settings = settingsRes.data ?? [];
  const agents = agentsRes.data ?? [];
  const dnc = dncRes.data ?? [];
  const c = countsRes.data;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* ---- calling limits ------------------------------------------- */}
      <Panel title="Calling limits">
        <div className="divide-y divide-line">
          {settings.map((s) => (
            <form key={s.key} action={saveSetting} className="flex items-end gap-2 px-4 py-3">
              <input type="hidden" name="key" value={s.key} />
              <label className="flex-1">
                <span className="block text-xs font-medium">
                  {s.key.replace(/_/g, " ")}
                </span>
                <span className="mb-1 block text-[10px] text-faint">
                  updated {dateTime(s.updated_at)}
                </span>
                <input
                  name="value"
                  defaultValue={
                    typeof s.value === "object"
                      ? JSON.stringify(s.value)
                      : String(s.value)
                  }
                  className="w-full rounded border border-line px-2 py-1 text-xs"
                />
              </label>
              <button
                type="submit"
                className="rounded border border-line px-2.5 py-1.5 text-[11px] text-muted hover:border-accent hover:text-accent"
              >
                Save
              </button>
            </form>
          ))}
        </div>
        <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-faint">
          The daily cap is enforced in the database, inside dial_precheck, so it
          holds regardless of which screen or script places the call. Only an
          admin can change it.
        </p>
      </Panel>

      {/* ---- twilio ---------------------------------------------------- */}
      <Panel title="Twilio">
        <dl className="px-4 py-2">
          <Field label="Configured">
            {cfg.missing.length === 0 ? (
              <Badge tone="bg-good-wash text-good">Ready</Badge>
            ) : (
              <Badge tone="bg-flag-wash text-flag">
                Missing {cfg.missing.join(", ")}
              </Badge>
            )}
          </Field>
          <Field label="Calls from">
            <span className="num">{phoneDisplay(cfg.from)}</span>
          </Field>
          <Field label="Rings your phone">
            <span className="num">{phoneDisplay(cfg.agent)}</span>
          </Field>
          <Field label="Public URL">
            {origin.ok ? (
              <span className="break-all text-[11px]">{origin.origin}</span>
            ) : (
              <Badge tone="bg-flag-wash text-flag">Not usable</Badge>
            )}
          </Field>
          <Field label="Webhook secret">
            {cfg.webhookSecret ? (
              <Badge tone="bg-good-wash text-good">Set</Badge>
            ) : (
              <Badge tone="bg-warn-wash text-warn">Not set</Badge>
            )}
          </Field>
        </dl>

        {/* The return path. Without this configured in Twilio, a business that
            texts STOP back to the number that called them is ignored. */}
        <div className="border-t border-line px-4 py-3">
          <p className="text-[11px] font-semibold text-muted">
            Inbound webhook — paste into Twilio
          </p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-faint">
            Phone Numbers → your number → Messaging → “A message comes in”.
            Replies land on the lead timeline, and STOP or REMOVE suppresses the
            number automatically.
          </p>
          <code className="mt-1.5 block overflow-x-auto rounded bg-wash px-2 py-1.5 text-[10px]">
            {origin.ok
              ? `${origin.origin}/api/twilio/inbound${
                  cfg.webhookSecret ? `?k=${cfg.webhookSecret}` : ""
                }`
              : "Set PUBLIC_BASE_URL first"}
          </code>
        </div>
        <div className="space-y-2 border-t border-line px-4 py-3 text-[11px] leading-relaxed text-faint">
          {!origin.ok && (
            <p className="text-flag">
              <strong>WhatsApp sending is blocked.</strong> {origin.detail} Calls
              still work, but Twilio cannot return call status or recordings
              either, so outcomes must be set by hand.
            </p>
          )}
          <p>
            Trial Twilio accounts can only call numbers you have verified in the
            Twilio console. That is the most common reason a call fails here.
          </p>
        </div>
      </Panel>

      {/* ---- agents ---------------------------------------------------- */}
      <Panel title={`Agents · ${agents.length}`}>
        {agents.length === 0 ? (
          <Empty title="No agents yet" />
        ) : (
          <ul className="divide-y divide-line">
            {agents.map((a) => (
              <li
                key={a.id}
                className="flex items-baseline justify-between gap-3 px-4 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm">{a.full_name}</span>
                  <span className="block truncate text-[11px] text-faint">
                    {a.email}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <Badge tone={a.role === "admin" ? "bg-accent-wash text-accent" : ""}>
                    {a.role}
                  </Badge>
                  <span className="num mt-0.5 block text-[10px] text-faint">
                    target {a.daily_call_target}/day
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ---- suppression list ------------------------------------------ */}
      <Panel title={`Removed on request · ${nf(c?.dnc_total ?? 0)}`}>
        {dnc.length === 0 ? (
          <Empty
            title="Nobody has asked to be removed"
            hint="Marking a lead DNC writes its number here, and dial_precheck then refuses to return it."
          />
        ) : (
          <ul className="divide-y divide-line">
            {dnc.map((d) => (
              <li key={d.id} className="px-4 py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="num text-xs">{phoneDisplay(d.phone)}</span>
                  <span className="text-[10px] text-faint">{dateTime(d.added_at)}</span>
                </div>
                <span className="block truncate text-[11px] text-muted">
                  {d.business_name} {d.reason ? `— ${d.reason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ---- what is loaded -------------------------------------------- */}
      <Panel title="Data loaded" className="lg:col-span-2">
        <dl className="grid gap-x-6 px-4 py-2 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Businesses">{nf(c?.businesses_total)}</Field>
          <Field label="Reports">{nf(c?.reports_total)}</Field>
          <Field label="Candidates on the call sheet">{nf(c?.candidates_total)}</Field>
          <Field label="Sites crawled">{nf(c?.crawled_total)}</Field>
          <Field label="Reachable by phone">{nf(c?.with_phone)}</Field>
          <Field label="Mobile numbers">{nf(c?.with_mobile)}</Field>
          <Field label="With an email">{nf(c?.with_email)}</Field>
          <Field label="With WhatsApp">{nf(c?.with_whatsapp)}</Field>
          <Field label="Queue still open">{nf(c?.queue_open)}</Field>
        </dl>
        <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-faint">
          Reload from source with <code>npm run db:load</code>. That replaces the
          imported tables only — leads, calls, activities and deals are never
          touched by the loader.
        </p>
      </Panel>
    </div>
  );
}
