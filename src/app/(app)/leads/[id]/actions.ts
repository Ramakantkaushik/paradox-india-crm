"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { CallOutcome, LeadStatus, OutreachChannel } from "@/lib/filters";

/**
 * Lead mutations.
 *
 * Each one goes through an RPC rather than writing tables directly, so the lead
 * row, the timeline entry and any side effect (a DNC insert, a follow-up task)
 * happen in one transaction. A note that saved while its timeline entry failed
 * would be worse than an error.
 *
 * The RPC arguments are optional in Postgres, which the generated types express
 * as `string | undefined` rather than `string | null`. Empty values are therefore
 * normalised to undefined — passing null would be a type error and, worse, would
 * overwrite an existing value with nothing.
 */

type Result = { ok: boolean; error?: string };

const orUndefined = (s: string | null | undefined): string | undefined =>
  s && s.trim() ? s.trim() : undefined;

export async function setStatus(
  businessId: number,
  status: LeadStatus,
  note?: string,
): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_lead_status", {
    p_business_id: businessId,
    p_status: status,
    p_note: orUndefined(note),
  });
  revalidatePath(`/leads/${businessId}`);
  revalidatePath("/queue");
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function addNote(
  businessId: number,
  body: string,
  channel?: OutreachChannel,
): Promise<Result> {
  const text = orUndefined(body);
  if (!text) return { ok: false, error: "Note is empty" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_note", {
    p_business_id: businessId,
    p_body: text,
    p_channel: channel,
  });
  revalidatePath(`/leads/${businessId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function logOutcome(input: {
  callId: number;
  businessId: number;
  outcome: CallOutcome;
  notes?: string;
  status?: LeadStatus;
  followUpAt?: string;
  followUpNote?: string;
}): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_call_outcome", {
    p_call_id: input.callId,
    p_outcome: input.outcome,
    p_notes: orUndefined(input.notes),
    p_status: input.status,
    // A datetime-local value carries no zone. The operator is in IST, so it is
    // read as IST rather than as the server's UTC, which would shift a 10am
    // callback to 3:30pm.
    p_next_action_at: input.followUpAt ? `${input.followUpAt}:00+05:30` : undefined,
    p_next_action: orUndefined(input.followUpNote),
  });
  revalidatePath(`/leads/${input.businessId}`);
  revalidatePath("/queue");
  revalidatePath("/calls");
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function setTags(businessId: number, tags: string[]): Promise<Result> {
  const supabase = await createClient();
  await supabase.rpc("ensure_lead", { p_business_id: businessId });
  const { error } = await supabase
    .from("leads")
    .update({ tags })
    .eq("business_id", businessId);
  revalidatePath(`/leads/${businessId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function markQueueDone(businessId: number): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_queue_done", {
    p_business_id: businessId,
  });
  revalidatePath("/queue");
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function releaseLead(businessId: number): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_lead", { p_business_id: businessId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * End a cooling-off period early.
 *
 * Allowed, because the operator may know something the database does not — they
 * replied, or a mutual contact introduced you. It is logged either way, so
 * "we messaged them three days after they said no" stays answerable.
 */
export async function unsnooze(businessId: number, note?: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("unsnooze_lead", {
    p_business_id: businessId,
    p_note: orUndefined(note),
  });
  revalidatePath(`/leads/${businessId}`);
  return error ? { ok: false, error: error.message } : { ok: true };
}
