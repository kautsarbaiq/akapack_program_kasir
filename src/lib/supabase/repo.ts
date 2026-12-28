'use client'

// Lapisan akses data generik. Mengembalikan null jika Supabase belum siap,
// sehingga store bisa fallback ke data lokal/mock tanpa error.

import { getSupabaseBrowser } from './client'
import { isSupabaseConfigured } from './config'

type PageResult = { data: unknown[] | null; error: { message: string } | null; count?: number | null }

/**
 * Ambil SEMUA halaman sebuah kueri (PostgREST membatasi 1000 baris/permintaan). Halaman pertama
 * sekaligus menghitung total baris, sisanya diambil BERSAMAAN (4 sekaligus) — dulu satu per satu,
 * sehingga 14 halaman transaksi = 14× bolak-balik ke server sebelum kasir bisa dipakai.
 * `page(from, to, withCount)` membangun kueri dengan urutan yang stabil (tie-break id).
 * null bila halaman pertama gagal; sebagian halaman gagal → yang berhasil tetap dikembalikan.
 */
export async function fetchPages<T>(
  label: string,
  page: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult>,
): Promise<T[] | null> {
  const PAGE = 1000
  const first = await page(0, PAGE - 1, true)
  if (first.error) {
    console.warn(`[akapack] gagal load ${label}:`, first.error.message)
    return null
  }
  const out = (first.data ?? []) as T[]
  if (out.length < PAGE) return out
  const total = first.count ?? null
  const rest: number[] = []
  if (total != null) for (let from = PAGE; from < total; from += PAGE) rest.push(from)
  else {
    // Jumlah tak diketahui → kembali ke cara berurutan.
    for (let from = PAGE; ; from += PAGE) {
      const r = await page(from, from + PAGE - 1, false)
      if (r.error) { console.warn(`[akapack] gagal load ${label}:`, r.error.message); break }
      const rows = (r.data ?? []) as T[]
      out.push(...rows)
      if (rows.length < PAGE) break
    }
    return out
  }
  const pages: T[][] = []
  for (let i = 0; i < rest.length; i += 4) {
    const batch = await Promise.all(rest.slice(i, i + 4).map((from) => page(from, from + PAGE - 1, false)))
    for (const r of batch) {
      if (r.error) { console.warn(`[akapack] gagal load ${label}:`, r.error.message); continue }
      pages.push((r.data ?? []) as T[])
    }
  }
  for (const p of pages) out.push(...p)
  // Baris yang bergeser antar halaman (data baru masuk saat memuat) bisa muncul dua kali.
  const seen = new Set<unknown>()
  return out.filter((r) => {
    const id = (r as { id?: unknown }).id
    if (id == null) return true
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

export async function fetchAll<T>(
  table: string,
  orderBy = 'created_at',
  ascending = false
): Promise<T[] | null> {
  if (!isSupabaseConfigured()) return null
  try {
    const sb = getSupabaseBrowser()
    return await fetchPages<T>(table, (from, to, withCount) => sb
      .from(table)
      .select('*', withCount ? { count: 'exact' } : undefined)
      .order(orderBy, { ascending }).order('id', { ascending: true }) // tie-break unik agar paginasi deterministik
      .range(from, to))
  } catch (e) {
    console.warn(`[akapack] error load ${table}:`, e)
    return null
  }
}

export async function insertRow<T>(table: string, row: Record<string, unknown>): Promise<T | null> {
  if (!isSupabaseConfigured()) return null
  try {
    const { data, error } = await getSupabaseBrowser().from(table).insert(row).select().single()
    if (error) {
      console.warn(`[akapack] gagal insert ${table}:`, error.message)
      return null
    }
    return data as T
  } catch (e) {
    console.warn(`[akapack] error insert ${table}:`, e)
    return null
  }
}

export async function updateRow<T>(
  table: string,
  id: string,
  patch: Record<string, unknown>
): Promise<T | null> {
  if (!isSupabaseConfigured()) return null
  try {
    const { data, error } = await getSupabaseBrowser().from(table).update(patch).eq('id', id).select().single()
    if (error) {
      console.warn(`[akapack] gagal update ${table}:`, error.message)
      return null
    }
    return data as T
  } catch (e) {
    console.warn(`[akapack] error update ${table}:`, e)
    return null
  }
}

export async function deleteRow(table: string, id: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false
  try {
    const { error } = await getSupabaseBrowser().from(table).delete().eq('id', id)
    if (error) {
      console.warn(`[akapack] gagal delete ${table}:`, error.message)
      return false
    }
    return true
  } catch (e) {
    console.warn(`[akapack] error delete ${table}:`, e)
    return false
  }
}
