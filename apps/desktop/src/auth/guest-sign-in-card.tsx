import {
  setAccountPromptDismissed,
  useAccountPromptDismissed,
} from "@/agents/dismissed-account-prompts";
import { Button } from "@/components/ui/button";
import { SidebarCard, SidebarCardPlace } from "@/components/ui/sidebar-card";

const DISMISSAL_KEY = "guest-sign-in";

/**
 * Tells a guest what an account adds. It is remembered like the account prompts in a chat, and
 * offers no more than the account menu's Sign in does, which stays after a dismissal.
 */
export function GuestSignInCard({
  onSignIn,
  onDismissed,
}: {
  onSignIn: () => void;
  /** The focused × is gone by now, so the caller gives a keyboard user somewhere to continue. */
  onDismissed: () => void;
}) {
  const dismissed = useAccountPromptDismissed(DISMISSAL_KEY);
  return (
    <SidebarCardPlace show={!dismissed}>
      <SidebarCard
        aria-label="Sign in to Concors"
        title="Sign in to Concors"
        description="Use cloud machines and Concors on your phone."
        action={
          <Button variant="outline" size="sm" onClick={onSignIn}>
            Sign in
          </Button>
        }
        onDismiss={() => {
          setAccountPromptDismissed(DISMISSAL_KEY, true);
          onDismissed();
        }}
      />
    </SidebarCardPlace>
  );
}
