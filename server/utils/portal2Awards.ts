// Portal 2.0 — be kundsajten dela ut de automatiska achievements en medlem nu uppfyller. Reglerna bor i kundsajten,
// så adminpanelen anropar den (delad nyckel INTERNAL_API_SECRET, samma värde i båda apparna). Det är en förmån, inte ett
// krav: går anropet inte fram sparas köpet ändå och achievementen delas ut när kunden öppnar sitt konto.
export type AwardResult = { awarded: string[], note: string | null }

export const portal2AwardAchievements = async (memberId: string): Promise<AwardResult> => {
  const secret = String(process.env.INTERNAL_API_SECRET || '')
  const base = String(useRuntimeConfig().public.shopUrl || 'https://butiklyktan.se').replace(/\/$/, '')
  if (secret.length < 24) return { awarded: [], note: 'Achievements delas ut när kunden öppnar sitt konto.' }

  try {
    const res = await $fetch<{ awarded: { id: string, name: string }[] }>(`${base}/api/internal/award-achievements`, {
      method: 'POST', headers: { 'x-internal-secret': secret }, body: { memberId }, timeout: 8000
    })
    return { awarded: (res.awarded ?? []).map((a) => a.name), note: null }
  } catch {
    return { awarded: [], note: 'Achievements kunde inte delas ut just nu. De delas ut när kunden öppnar sitt konto.' }
  }
}
