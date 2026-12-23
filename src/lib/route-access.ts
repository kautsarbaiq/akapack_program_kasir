/**
 * Aturan akses rute per peran — SATU sumber untuk proxy.ts (server, di Vercel) dan AuthGuard (klien,
 * wajib di hosting statis seperti Cloudflare Pages / Tauri yang tak menjalankan proxy).
 * Mengembalikan path tujuan bila peran ini tak boleh membuka `path`, atau null bila boleh.
 */
export function routeRedirectFor(path: string, roleRaw: string | null | undefined): string | null {
  const role = (roleRaw || '').toLowerCase()
  if (!role || role === 'owner') return null

  // Tujuan redirect sesuai peran (hindari bounce ke halaman yang role itu tak boleh).
  const landing = role === 'sales' ? '/dashboard/surat-pesanan'
    : role === 'cashier' ? '/dashboard/karyawan/absensi'
    : '/dashboard'

  // Rute sensitif (akuntansi/laba-modal, pengaturan, kelola outlet/karyawan, promosi, pelanggan) hanya
  // untuk owner. Kelola karyawan: owner + MANAGER. Absensi tetap boleh untuk semua role.
  const ownerOnly =
    path.startsWith('/dashboard/akuntansi') ||
    path.startsWith('/dashboard/pengaturan') ||
    path.startsWith('/dashboard/outlet') ||
    path.startsWith('/dashboard/promosi') ||
    path.startsWith('/dashboard/pelanggan') ||
    (path.startsWith('/dashboard/karyawan') && !path.startsWith('/dashboard/karyawan/absensi') && role !== 'manager')
  if (ownerOnly) return landing

  // MANAGER: dilarang lihat omzet/laba/per-kasir → tutup Laporan Penjualan & Riwayat Transaksi.
  if (role === 'manager' && (path.startsWith('/dashboard/penjualan') || path.startsWith('/dashboard/laporan'))) {
    return '/dashboard'
  }

  // CASHIER (karyawan): whitelist — TIDAK boleh edit stok (pembelian/stok-keluar/opname/transfer/produk).
  // Boleh: absensi, lihat stok, riwayat/laporan penjualan, surat pesanan, penawaran.
  if (role === 'cashier') {
    const cashierOk =
      path.startsWith('/dashboard/karyawan/absensi') ||
      path === '/dashboard/inventori' ||
      path.startsWith('/dashboard/penjualan') ||
      path.startsWith('/dashboard/surat-pesanan') ||
      path.startsWith('/dashboard/penawaran')
    if (path.startsWith('/dashboard') && !cashierOk) return '/dashboard/karyawan/absensi'
  }

  // SALES: dikunci ke Surat Pesanan + Absensi. Dilarang POS & halaman dashboard lain.
  if (role === 'sales') {
    const salesOk = path === '/dashboard'
      || path.startsWith('/dashboard/surat-pesanan')
      || path.startsWith('/dashboard/penawaran')
      || path.startsWith('/dashboard/karyawan/absensi')
    if (path.startsWith('/pos') || (path.startsWith('/dashboard') && !salesOk)) return '/dashboard/surat-pesanan'
  }

  return null
}
