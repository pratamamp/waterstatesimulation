# Water State Simulator

Simulator distribusi air berbasis React, Vite, Tailwind CSS, Node.js dan SQLite. Tidak memerlukan ESP32.

## Menjalankan

Persyaratan: Node.js 24 atau lebih baru dan npm.

```bash
npm install
npm run dev
```

Buka `http://localhost:5173`. Backend berjalan pada `http://localhost:3333`, terikat ke localhost. Database dibuat di `data/water-state.sqlite`.

Untuk build dan menjalankan hasil build:

```bash
npm run build
npm start
```

Buka `http://localhost:3001`. Jalankan pengujian dengan `npm test`.

## Cakupan saat ini

- Simulasi reservoir, tiga branch, sembilan flow sensor, valve, skenario kebocoran, pompa manual dan otomatis.
- Dashboard real-time melalui SSE, API command, dan riwayat sesi dasar di SQLite.
- Endpoint `/api/v1/sensors` menyediakan 10 canonical sensor records.
- MQTT mendukung `mqtts`, `ws`, atau `wss` (satu transport aktif), publish sensor saat nilai berubah, dan mengirim ulang seluruh sensor saat reconnect.
- Distribusi dapat dimulai dan dihentikan melalui kontrol workflow. Toggle workflow otomatis mengisi reservoir bila belum penuh, memulai distribusi saat penuh, dan mengisi ulang pada level 15% sebelum mengulang siklus. Tombol hentikan menonaktifkan siklus. Pompa otomatis dan manual tetap tersedia secara terpisah; pompa manual tidak tersedia saat workflow otomatis aktif.
- Bukaan valve setiap branch dapat diatur 0–100% dengan slider dan diterapkan otomatis setelah pergeseran berhenti. Debit mengikuti bukaan secara linear; kebocoran Branch B dibatasi oleh debit masuk. Toggle menutup valve dan mempertahankan bukaan terakhir untuk dibuka kembali; jika slider disetel 0%, toggle membukanya kembali pada 100%.

## Konfigurasi MQTT

Kredensial berada di `.env` terpisah dan tidak masuk Git. Lihat `.env.example` untuk daftar konfigurasi. Pilih satu jalur di `MQTT_TRANSPORT`: `mqtts` (default, TLS/TCP), `ws`, atau `wss` (MQTT over WebSocket). Untuk `ws`/`wss`, atur `MQTT_WS_PATH` agar cocok dengan listener broker (sering kali `/mqtt`). Atur `MQTT_HOST` dan `MQTT_PORT` sesuai listener transport yang dipilih. `wss` direkomendasikan untuk koneksi remote; `ws` tidak mengenkripsi traffic dan hanya aman di jaringan tepercaya. Ubah nilai dan restart backend setelah mengubah file. Password yang mengandung `#` harus diapit tanda kutip. Gunakan `MQTT_CA_FILE` bila broker TLS memakai CA privat; verifikasi sertifikat selalu aktif.

Seperti firmware ESP32, seluruh sensor dikirim ke satu topic `MQTT_TOPIC_ROOT` (default `/wateresriid`), tanpa tambahan `/sensor/{id}`. Setiap pesan berisi satu canonical sensor record, QoS 0, tanpa retain. Slash awal atau akhir merupakan bagian dari topic dan dipertahankan. Counter berhasil berarti publish dikirim oleh client, bukan konfirmasi penerimaan broker. Dashboard dan `/api/v1/transports/status` menampilkan transport aktif, status, dan endpoint tanpa membuka kredensial. Topic status perangkat firmware belum diimplementasikan.

HTTP Velocity, halaman konfigurasi telemetry, detail riwayat, ekspor, dan autentikasi belum diimplementasikan. Aplikasi hanya ditujukan untuk penggunaan lokal; jangan expose ke jaringan publik tanpa autentikasi, proteksi CSRF, dan hardening tambahan. Nilai simulasi bukan model hidraulik untuk kontrol perangkat fisik.
