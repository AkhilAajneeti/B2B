/**
 * When does a lead count as VERIFIED? (2026-12-15)
 *
 * `cLeadVerificationStatus` on Lead is an enum whose options come from Lead
 * status, and EspoCRM gives it the default "New" — it can never be empty. So
 * "New" is the field's "not verified yet" value, not a verifier's finding:
 *   - Verified Leads never lists a "New" lead and does not offer it as a filter,
 *   - the tables show "Not verified" for it,
 *   - the Lead Verification card does not offer "New" as a choice, so a
 *     verifier cannot record a result that would read as unverified.
 */
export const NOT_VERIFIED_VALUES = ["New"];

export const isVerifiedStatus = (value) =>
  Boolean(value) && !NOT_VERIFIED_VALUES.includes(value);
