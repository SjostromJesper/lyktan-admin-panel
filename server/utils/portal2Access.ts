// Who may open Portal 2.0: the owner, plus the accounts listed in PORTAL2_EMAILS (comma-separated). The list
// lives in the environment so that staff e-mail addresses never end up in the repository.
export const portal2Allowed = (email: string | null | undefined) => {
  const value = String(email ?? '').trim().toLowerCase()
  if (!value) return false
  if (value === SUPER_ADMIN_EMAIL) return true

  return String(process.env.PORTAL2_EMAILS ?? '')
    .toLowerCase()
    .split(/[,;\s]+/)
    .includes(value)
}
