import React from "react";
import Routes from "./Routes";
import { Toaster } from "react-hot-toast";
import { NotificationProvider } from "./NotificationContext";
import RestrictedAccessGuard from "./components/RestrictedAccessGuard";
import SessionRefresher from "./components/SessionRefresher";
import StepUpGate from "./components/StepUpGate";
function App() {
  return (
    <>
      {/* Deterrent only — see the file header for what it cannot block. */}
      <RestrictedAccessGuard />
      {/* Pulls fresh roles/ACL once per app load, so permission changes in
          EspoCRM apply without the user having to sign out. Renders nothing
          and never ends the session. */}
      <SessionRefresher />
      <Toaster position="top-right" reverseOrder={false} />
      {/* Step-up verification. OUTSIDE <Routes> deliberately: inside, a
          navigation would unmount the dialog and leave whatever called
          ensureStepUp() waiting on a promise that can never settle. */}
      <StepUpGate />
      <NotificationProvider>
        <Routes />
      </NotificationProvider>
    </>
  );
}

export default App;
