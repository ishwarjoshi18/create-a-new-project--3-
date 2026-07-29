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
import { normalizePhone } from "@/lib/utils"
import { useAsync, useRequireAuth } from "@/lib/hooks"
import { useTranslation } from "@/src/i18n/useTranslation"
import { RELATIONS, type Guardian } from "@/lib/types"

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
  const { t } = useTranslation()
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
      setFormError(t("guardian.enterGuardianName"))
      return
    }
    if (!/^\d{10}$/.test(phone)) {
      setFormError(t("guardian.phone10Digits"))
      return
    }
    if (email && !email.includes("@")) {
      setFormError(t("guardian.invalidEmailOrBlank"))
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
        toast.success(t("guardian.guardianUpdated", { name: guardianName }))
      } else {
        await api.addGuardian({
          guardianName,
          phone,
          email: email || undefined,
          relation: form.relation,
        })
        toast.success(t("guardian.guardianAdded", { name: guardianName }))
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
      toast.success(t("guardian.guardianRemoved", { name: guardian.guardianName }))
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
      title={t("guardian.title")}
      subtitle={t("guardian.subtitle")}
      icon={<Users className="size-6 text-secondary" />}
    >
      {/* Circle summary */}
      <div className="mb-4 flex items-center gap-3 rounded-2xl glass p-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 ring-1 ring-primary/40">
          <ShieldCheck className="size-5 text-secondary" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium tracking-tight">
            {t("guardian.countOfMax", { count: guardians.length, max: maxGuardians })}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {/* The SHEild ID is interpolated so Hindi word order stays correct;
                the ID itself is never translated. */}
            {user?.sheildId
              ? t("guardian.shareIdWith", { id: user.sheildId })
              : t("guardian.shareIdPlain")}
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
          title={t("guardian.noGuardiansTitle")}
          desc={t("guardian.noGuardiansDesc")}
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
                          aria-label={t("guardian.registeredGuardian")}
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
                    aria-label={t("guardian.editAria", { name: g.guardianName })}
                    className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary/10 hover:text-secondary disabled:opacity-50"
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmId(confirmId === g._id ? null : g._id)}
                    disabled={!!removingId}
                    aria-label={t("guardian.removeAria", { name: g.guardianName })}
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
                    {t("guardian.removeConfirm", { name: g.guardianName })}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      disabled={removingId === g._id}
                      className="rounded-lg border border-border bg-input/30 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-input/50 disabled:opacity-60"
                    >
                      {t("common.cancel")}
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
                      {t("guardian.remove")}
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
            {t("guardian.addGuardian")}
          </button>
          {isFull && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {t("guardian.circleFull", { max: maxGuardians })}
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
              {editing ? t("guardian.editGuardianTitle") : t("guardian.newGuardian")}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label={t("guardian.closeForm")}
              className="flex size-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-input/50 hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-4 space-y-4">
            <Field
              label={t("auth.fullName")}
              value={form.guardianName}
              onChange={(v) => setForm((f) => ({ ...f, guardianName: v }))}
              placeholder={t("guardian.namePlaceholder")}
              disabled={saving}
            />

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-foreground">
                {t("guardian.relationship")}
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
              label={t("auth.phoneNumber")}
              value={form.phone}
              onChange={(v) => setForm((f) => ({ ...f, phone: v }))}
              placeholder="9876543210"
              disabled={saving}
              inputMode="tel"
            />
            <Field
              label={t("guardian.emailOptional")}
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
              {t("common.cancel")}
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
                ? t("guardian.saving")
                : editing
                  ? t("guardian.saveChanges")
                  : t("guardian.saveGuardian")}
            </button>
          </div>
        </form>
      )}

      <button
        type="button"
        onClick={() => navigate("/dashboard")}
        className="mt-6 w-full rounded-xl border border-secondary/40 bg-secondary/5 px-5 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary/15"
      >
        {t("guardian.returnToDashboard")}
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
