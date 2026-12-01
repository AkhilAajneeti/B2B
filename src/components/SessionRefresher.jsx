import { useEffect } from "react";
import { refreshSessionUser } from "services/auth.service";

/**
 * Re-syncs the signed-in user's roles and ACL once per app load.
 *
 * Sessions last ~30 days, but `acl` and `login_object` used to be written
 * only at login — so a permission changed in EspoCRM could sit unapplied in
 * someone's browser for the whole month, and a revoked one kept being
 * honoured by the UI for just as long. This closes that gap without making
 * anyone sign out: opening or refreshing the CRM is now enough.
 *
 * Renders nothing. It is a component rather than a call in `App()` so the
 * work happens in an effect, after paint — the app must not wait on a network
 * round-trip before showing anything, and the stored permissions are good
 * enough to render the first frame with.
 *
 * Fire-and-forget by design: `refreshSessionUser` resolves `false` on any
 * failure and never ends the session, so there is nothing to handle here. A
 * genuinely dead token is caught by the next real request's 401.
 */
const SessionRefresher = () => {
  useEffect(() => {
    // Not awaited and not cancelled on unmount: the only effect is two
    // localStorage writes, which are harmless whenever they land. Aborting it
    // would just mean the refresh didn't happen.
    refreshSessionUser();
  }, []);

  return null;
};

export default SessionRefresher;
