import { useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Users,
  Plus,
  Phone,
  Heart,
  Trash2,
  Check,
  UserPlus,
  ShieldCheck,
  Pencil,
  X,
  Mail,
  BadgeCheck,
} from "lucide-react"
import { AppPage } from "@/components/sheild/app-page"
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
  PageLoader,
} from "@/components/sheild/states"
import { useToast } from "@/components/sheild/toast"
import { api, toErrorMessage } from "@/lib/api"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { RELATIONS, type Guardian } from "@/lib/types"

// Accepts "+91 98765 43210" / "09876543210" and stores the bare 10 digits.
function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, "")
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2)
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1)
  return digits
}

type FormState = {
  guardianName: string
  relation: string
  phone: string
  email: string
}

const EMPTY_FORM: FormState = {
  guardianName: "",
  relation: "Friend",
  phone: "",
  email: "",
}

export default function GuardiansPage() {
  const navigate = useNavigate()
  const { user, ready } = useRequireAuth()
  const toast = useToast()

  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Guardian | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState("")
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const { data, loading, error, reload } = useAsync(
    () => api.getGuardians(),
    { enabled: ready },
  )

  const guardians = data?.guardians ?? []
  const maxGuardians = data?.maxGuardians ?? 5
  const isFull = guardians.length >= maxGuardians

  function openAdd() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setFormError("")
    setShowForm(true)
  }

  function openEdit(guardian: Guardian) {
    setEditing(guardian)
    setForm({
      guardianName: guardian.guardianName,
      relation: guardian.relation,
      phone: guardian.phone,
      email: guardian.email || "",
    })
    setFormError("")
    setShowForm(true)
  }

  function closeForm() {
    setShowForm(false)
    setEditing(null)
    setForm(EMPTY_FORM)
    setFormError("")
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setFormError("")

    const guardianName = form.guardianName.trim()
    const phone = normalizePhone(form.phone)
    const email = form.email.trim().toLowerCase()

    // Client-side checks mirror the backend so users get instant feedback.
    if (guardianName.length < 2) {
      setFormError("Please enter the guardian's full name.")
      return
    }
    if (!/^\d{10}$/.test(phone)) {
      setFormError("Phone number must be exactly 10 digits.")
      return
    }
    if (email && !email.includes("@")) {
      setFormError("Please enter a valid email address, or leave it blank.")
      return
    }

    setSaving(true)
    try {
      if (editing) {
        await api.updateGuardian(editing._id, {
          guardianName,
          phone,
          email,
          relation: form.relation,
        })
        toast.success(`${guardianName} updated`)
      } else {
        await api.addGuardian({
          guardianName,
          phone,
          email: email || undefined,
          relation: form.relation,
        })
        toast.success(`${guardianName} added to your circle`)
      }
      closeForm()
      await reload()
    } catch (err) {
      setFormError(toErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove(guardian: Guardian) {
    setRemovingId(guardian._id)
    try {
      await api.deleteGuardian(guardian._id)
      toast.success(`${guardian.guardianName} removed`)
      setConfirmId(null)
      await reload()
    } catch (err) {
      toast.error(toErrorMessage(err))
    } finally {
      setRemovingId(null)
    }
  }

  if (!ready) return <PageLoader />

  return (
    <AppPage
      title="Guardian Circle"
      subtitle="The trusted people who are alerted when you need help."
      icon={<Users className="size-6 text-secondary" />}
    >
      {/* Circle summary */}
      <div className="mb-4 flex items-center gap-3 rounded-2xl glass p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
          <ShieldCheck className="size-5 text-secondary" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium tracking-tight">
            {guardians.length} of {maxGuardians} guardians
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Share your SHEild ID
            {user?.sheildId ? (
              <>
                {" "}
                <span className="font-mono font-medium text-secondary">
                  {user.sheildId}
                </span>
              </>
            ) : null}{" "}
            so guardians can register their own account and watch your journeys.
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorState message={error} onRetry={reload} />
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3">
          <CardSkeleton className="h-20" />
          <CardSkeleton className="h-20" />
        </div>
      ) : guardians.length === 0 && !showForm ? (
        <EmptyState
          icon={<Users className="size-5 text-secondary" />}
          title="No guardians yet"
          desc="Add the people you trust most. They'll be alerted with your live location whenever you need help."
        />
      ) : (
        <div className="space-y-3">
          {guardians.map((g) => (
            <div
              key={g._id}
              className="rounded-2xl glass p-4 transition-all duration-300"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-sm font-semibold text-secondary ring-1 ring-primary/40">
                    {g.guardianName.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-medium tracking-tight">
                      <span className="truncate">{g.guardianName}</span>
                      {g.isRegistered && (
                        <BadgeCheck
                          className="size-3.5 shrink-0 text-secondary"
                          aria-label="Registered guardian"
                        />
                      )}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="size-3 text-secondary" />
                        {g.relation}
                      </span>
                      <span className="text-muted-foreground/50">•</span>
                      <a
                        href={`tel:${g.phone}`}
                        className="inline-flex items-center gap-1 transition-colors hover:text-secondary"
                      >
                        <Phone className="size-3 text-secondary" />
                        {g.phone}
                      </a>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(g)}
                    disabled={!!removingId}
                    aria-label={`Edit ${g.guardianName}`}
                    className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary/10 hover:text-secondary disabled:opacity-50"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmId(confirmId === g._id ? null : g._id)}
                    disabled={!!removingId}
                    aria-label={`Remove ${g.guardianName}`}
                    className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary/10 hover:text-secondary disabled:opacity-50"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>

              {/* Inline delete confirmation — destructive and easy to mis-tap */}
              {confirmId === g._id && (
                <div className="mt-3 flex animate-pop-in flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3">
                  <p className="text-sm text-foreground">
                    Remove {g.guardianName} from your circle?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      disabled={removingId === g._id}
                      className="rounded-lg border border-border bg-input/30 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-input/50 disabled:opacity-60"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(g)}
                      disabled={removingId === g._id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-destructive px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      {removingId === g._id && (
                        <span className="size-3 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
                      )}
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!showForm && (
        <>
          <button
            type="button"
            onClick={openAdd}
            disabled={isFull || loading}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="size-4 text-secondary" />
            Add Guardian
          </button>
          {isFull && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              Your circle is full ({maxGuardians} maximum). Remove someone to add
              a new guardian.
            </p>
          )}
        </>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="mt-4 animate-pop-in rounded-2xl glass p-6"
        >
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-semibold tracking-tight">
              <UserPlus className="size-4 text-secondary" />
              {editing ? "Edit guardian" : "New guardian"}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Close form"
              className="flex size-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-input/50 hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <Field
              label="Full name"
              value={form.guardianName}
              onChange={(v) => setForm((f) => ({ ...f, guardianName: v }))}
              placeholder="e.g. Riya Kapoor"
              disabled={saving}
            />

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">
                Relationship
              </span>
              <select
                value={form.relation}
                onChange={(e) =>
                  setForm((f) => ({ ...f, relation: e.target.value }))
                }
                disabled={saving}
                className="w-full rounded-xl border border-border bg-input/40 px-3 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-secondary/60 disabled:opacity-60"
              >
                {RELATIONS.map((r) => (
                  <option key={r} value={r} className="bg-background">
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <Field
              label="Phone number"
              value={form.phone}
              onChange={(v) => setForm((f) => ({ ...f, phone: v }))}
              placeholder="9876543210"
              disabled={saving}
              inputMode="tel"
            />
            <Field
              label="Email (optional)"
              value={form.email}
              onChange={(v) => setForm((f) => ({ ...f, email: v }))}
              placeholder="riya@example.com"
              disabled={saving}
              icon={<Mail className="size-4 text-secondary" />}
            />
          </div>

          {formError && (
            <div className="mt-4">
              <ErrorState message={formError} />
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="flex-1 rounded-xl border border-border bg-input/30 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-input/50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !form.guardianName.trim() || !form.phone.trim()}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[linear-gradient(120deg,#A855F7,#EC4899)] px-5 py-3 text-sm font-medium text-primary-foreground transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? (
                <span className="size-4 animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground" />
              ) : (
                <Check className="size-4" />
              )}
              {saving
                ? "Saving…"
                : editing
                  ? "Save Changes"
                  : "Save Guardian"}
            </button>
          </div>
        </form>
      )}

      <button
        type="button"
        onClick={() => navigate("/dashboard")}
        className="mt-6 w-full rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
      >
        Return to Dashboard
      </button>
    </AppPage>
  )
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  icon,
  inputMode,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder: string
  disabled?: boolean
  icon?: React.ReactNode
  inputMode?: "tel" | "text" | "email"
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-foreground">
        {label}
      </span>
      <span className="flex items-center gap-2 rounded-xl border border-border bg-input/40 px-3 py-2.5 transition-colors focus-within:border-secondary/60">
        {icon}
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          inputMode={inputMode}
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60"
        />
      </span>
    </label>
  )
}
