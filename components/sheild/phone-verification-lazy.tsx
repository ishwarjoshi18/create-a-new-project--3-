// Lazy boundary for the phone verification step.
//
// The Firebase auth SDK is ~120 kB and is only needed once someone actually
// reaches the OTP step. Login and Signup are eagerly bundled (they are the
// first paint for a new visitor), so importing Firebase directly from them put
// the whole SDK in the landing page's chunk. This defers it to the moment it
// is used.

import { Suspense, lazy } from "react"
import { Loader2 } from "lucide-react"

import type { PhoneVerificationProps } from "./phone-verification"

const Impl = lazy(() =>
  import("./phone-verification").then((m) => ({ default: m.PhoneVerification })),
)

export function PhoneVerification(props: PhoneVerificationProps) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col items-center py-10 text-center">
          <Loader2 className="size-6 animate-spin text-secondary" />
          <p className="mt-3 text-sm text-muted-foreground">
            Preparing secure verification…
          </p>
        </div>
      }
    >
      <Impl {...props} />
    </Suspense>
  )
}
