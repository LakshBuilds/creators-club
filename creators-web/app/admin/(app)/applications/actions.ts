"use server";

import { revalidatePath } from "next/cache";
import { requireAdminSession } from "@/lib/admin-session";
import { getAdminClient } from "@/lib/admin-supabase";

const ALLOWED = new Set(["pending", "accepted", "rejected"]);

export async function setApplicationStatus(formData: FormData) {
  await requireAdminSession();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !ALLOWED.has(status)) return;

  const supabase = getAdminClient();
  const { error } = await supabase.from("applications").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);

  revalidatePath("/admin/applications");
}
