// Fathom settings. Fill in the two Supabase values to switch from Demo mode to the real,
// shared game (README.md step 2 shows where to find them). Both are safe to publish:
// the anon key only allows what the database rules in supabase/schema.sql permit.
window.FATHOM_CONFIG = {
  SUPABASE_URL: "https://pkfddqkjgpmzlscyydpo.supabase.co",        // e.g. "https://abcdxyz.supabase.co"
  SUPABASE_ANON_KEY: "sb_publishable_VOeIA-hCK_vzIC9wLawK2w__F3F3a8q",   // the long "anon public" key

  // Dive #1 is on this date. Every day after it gets the next number.
  LAUNCH_DATE: "2026-12-14",
  // New dive at midnight in this time zone (must match game_today() in supabase/schema.sql).
  TIMEZONE: "Europe/London",
  // Seconds per prompt.
  SECONDS_PER_PROMPT: 25,
};
