import { create } from 'zustand'
import type { Attendance, Employee } from '@/types'
import { getSupabaseBrowser } from '@/lib/supabase/client'
import { isSupabaseConfigured, DEFAULT_TENANT_ID } from '@/lib/supabase/config'
import { fetchPages } from '@/lib/supabase/repo'
import { generateId, localDay } from '@/lib/utils'
import { useEmployeeStore } from './use-employee-store'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (s?: string | null): s is string => !!s && UUID_RE.test(s)

interface AttendanceRow {
  id: string
  employee_id: string
  outlet_id: string | null
  type: 'in' | 'out'
  timestamp: string
  created_at: string
}

const sameDay = (a: string, b: string) => localDay(a) === localDay(b)

interface AttendanceStore {
  records: Attendance[]
  loaded: boolean
  /** Tanggal lokal (YYYY-MM-DD) paling awal yang sudah termuat; '' = semua riwayat. */
  loadedSince: string | null
  /** Muat absensi sejak `sinceDay` (default: 40 hari terakhir — cukup untuk rekap bulan berjalan). */
  fetch: (sinceDay?: string) => Promise<void>
  /** Pastikan absensi sejak `sinceDay` termuat (halaman analisis dengan rentang mundur). */
  ensureSince: (sinceDay: string) => void
  /** Catat clock-in/out; tipe ditentukan otomatis (toggle dari status hari ini). */
  clock: (employee: Employee, outletId: string) => { type: 'in' | 'out'; time: string }
  /** Record terakhir karyawan hari ini (untuk status hadir). */
  lastToday: (employeeId: string) => Attendance | undefined
}

export const useAttendanceStore = create<AttendanceStore>()((set, get) => ({
  records: [],
  loaded: false,
  loadedSince: null,

  ensureSince: (sinceDay) => {
    const have = get().loadedSince
    if (have !== null && (have === '' || have <= sinceDay)) return
    void get().fetch(sinceDay)
  },

  fetch: async (sinceDay) => {
    if (!isSupabaseConfigured()) {
      set({ loaded: true, loadedSince: '' })
      return
    }
    // Dulu SEMUA absensi sejak awal (±2,3 MB) dimuat tiap kasir dibuka. Muat ulang tak menyempitkan
    // cakupan yang sudah ada (mis. analisis sudah minta 3 bulan).
    const def = localDay(new Date(Date.now() - 40 * 86400000))
    const have = get().loadedSince
    const since = [sinceDay ?? def, ...(have !== null ? [have] : [])].reduce((a, b) => (a < b ? a : b))
    try {
      // Batas jendela dihitung dari tengah malam LOKAL tanggal `since`, halaman diambil bersamaan.
      const sinceIso = since ? new Date(`${since}T00:00:00`).toISOString() : null
      const data = await fetchPages<AttendanceRow>('attendance', (from, to, withCount) => {
        let q = getSupabaseBrowser()
          .from('attendance')
          .select('*', withCount ? { count: 'exact' } : undefined)
          .order('timestamp', { ascending: false }).order('id', { ascending: true })
          .range(from, to)
        if (sinceIso) q = q.gte('timestamp', sinceIso)
        return q
      })
      if (!data) { set({ loaded: true }); return }
      const employees = useEmployeeStore.getState().employees
      const mapped: Attendance[] = (data as AttendanceRow[]).map((r) => ({
        id: r.id,
        employee_id: r.employee_id,
        employee: employees.find((e) => e.id === r.employee_id),
        outlet_id: r.outlet_id ?? undefined,
        type: r.type,
        timestamp: r.timestamp,
        created_at: r.created_at,
      }))
      set({ records: mapped, loaded: true, loadedSince: since })
    } catch {
      set({ loaded: true })
    }
  },

  lastToday: (employeeId) => {
    const today = new Date().toISOString()
    return get().records.find((r) => r.employee_id === employeeId && sameDay(r.timestamp, today))
  },

  clock: (employee, outletId) => {
    const last = get().lastToday(employee.id)
    const type: 'in' | 'out' = last && last.type === 'in' ? 'out' : 'in'
    const now = new Date().toISOString()
    const rec: Attendance = {
      id: generateId('att'),
      employee_id: employee.id,
      employee,
      outlet_id: outletId,
      type,
      timestamp: now,
      created_at: now,
    }
    set((s) => ({ records: [rec, ...s.records] }))
    if (isSupabaseConfigured() && isUuid(employee.id)) {
      void (async () => {
        const { data } = await getSupabaseBrowser()
          .from('attendance')
          .insert({
            tenant_id: DEFAULT_TENANT_ID,
            employee_id: employee.id,
            outlet_id: isUuid(outletId) ? outletId : null,
            type,
            timestamp: now,
          })
          .select('id')
          .single()
        if (data) set((s) => ({ records: s.records.map((r) => (r.id === rec.id ? { ...r, id: (data as { id: string }).id } : r)) }))
      })()
    }
    return { type, time: now }
  },
}))
