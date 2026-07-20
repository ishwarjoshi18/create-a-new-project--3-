import { Suspense } from "react"
import { VerifyForm } from "@/components/sheild/verify-form"
import { AuthShell } from "@/components/sheild/auth-shell"

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <AuthShell badge="Secure verification">
          <div className="h-72 w-full max-w-md animate-pulse rounded-[1.75rem] glass" />
        </AuthShell>
      }
    >
      <VerifyForm />
    </Suspense>
  )
}
