'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { getSupabaseBrowser } from '@/lib/supabase/client'
import { isSupabaseConfigured } from '@/lib/supabase/config'
import { hasStaffSession, useCurrentUserStore } from '@/stores/use-current-user-store'
import { routeRedirectFor } from '@/lib/route-access'

function roleFromCookie(): string | null {
  if (typeof document === 'undefined') return null
  return document.cookie.match(/(?:^|;\s*)akapack-role=([^;]*)/)?.[1] || null
}

/**
 * Proteksi route sisi-klien. Diperlukan di build Tauri / static export yang TIDAK
 * menjalankan `proxy.ts` (middleware). Di web, ini lapis kedua setelah proxy.
 * Jika Supabase belum dikonfigurasi (mode mock), tidak mengunci apa pun.
 *
 * Tidak memakai state — anak dirender langsung, dan pengguna tanpa sesi dialihkan
 * ke /login sebagai efek samping (di web proxy sudah mencegah akses lebih dulu).
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter()

  useEffect(() => {
    if (!isSupabaseConfigured()) return
    let active = true
    const check = async () => {
      if (hasStaffSession()) return // karyawan login via nama+PIN — sesi valid
      const { data } = await getSupabaseBrowser().auth.getSession()
      if (active && !data.session) router.replace('/login')
    }
    void check()
    return () => { active = false }
  }, [router])

  // Batas akses per peran (kasir/manager/sales). Di Vercel proxy.ts sudah menjaganya di server; di
  // hosting statis (Cloudflare Pages, Tauri) hanya penjaga ini yang ada — aturannya sama persis.
  const pathname = usePathname()
  const role = useCurrentUserStore((s) => s.user?.role)
  useEffect(() => {
    if (!isSupabaseConfigured()) return
    const to = routeRedirectFor(pathname.replace(/\/$/, '') || '/', role ?? roleFromCookie())
    if (to) router.replace(to)
  }, [pathname, role, router])

  return <>{children}</>
}
