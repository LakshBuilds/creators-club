/**
 * Instagram advanced-permission gates.
 *
 * Meta approves each permission separately, so each has its own flag:
 *   - `instagram_business_manage_insights`: approved (Dec 2026). Reach, views
 *     and engagement work for every connected account.
 *   - `instagram_business_manage_comments`: NOT approved yet. It only works for
 *     Instagram accounts added as Testers on the Meta app; every other account
 *     gets a permissions error, so comment-triggered Auto-DM stays hidden.
 *
 * When Meta approves manage_comments, flip `IG_COMMENTS_APPROVED` to true. (No
 * other change needed; you can delete the tester list afterwards.)
 */

export const IG_INSIGHTS_APPROVED = true;

// Flip to `true` the moment manage_comments is approved.
export const IG_COMMENTS_APPROVED = false;

// Escape hatch for a review/QA build: set EXPO_PUBLIC_IG_ADVANCED=1 to force the
// gated features on regardless of the connected account.
const ENV_OVERRIDE = process.env.EXPO_PUBLIC_IG_ADVANCED === "1";

// Instagram accounts added as Testers on the Meta app (App roles → Instagram
// Tester). These are the only accounts for which Graph calls succeed
// before a permission is approved. Keep in sync with the Meta dashboard.
const IG_TESTER_USERNAMES = new Set([
  "chiragonscreen",
  "hatke_automation",
  "thebigtalk_media",
  "laksh_mahajan_",
  "goodmorningcuties"
]);

function normalizeHandle(username: string | null | undefined): string {
  return (username ?? "").trim().replace(/^@/, "").toLowerCase();
}

function gateOpen(approved: boolean, igUsername: string | null | undefined): boolean {
  if (approved || ENV_OVERRIDE) return true;
  return IG_TESTER_USERNAMES.has(normalizeHandle(igUsername));
}

/** True when reach / views / engagement insights may be used for this account. */
export function igInsightsEnabled(igUsername: string | null | undefined): boolean {
  return gateOpen(IG_INSIGHTS_APPROVED, igUsername);
}

/** True when comment-triggered Auto-DM may be used for this account. */
export function igCommentsEnabled(igUsername: string | null | undefined): boolean {
  return gateOpen(IG_COMMENTS_APPROVED, igUsername);
}
