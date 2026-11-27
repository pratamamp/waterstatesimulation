# PRD — Opsi MQTT over WebSocket

| Atribut | Nilai |
|---|---|
| Produk | Water State Simulator |
| Status | Draft untuk review; belum diimplementasikan |
| Scope | Menambah pilihan koneksi publisher MQTT melalui WebSocket |

## 1. Konteks repo

Backend saat ini mengirim canonical sensor records melalui MQTT.js ke broker dengan TLS (`mqtts`). Konfigurasi memakai environment variable, publish ke satu topic root, QoS 0, tanpa retain. Dashboard menampilkan status MQTT. Konfigurasi melalui UI belum tersedia.

## 2. Tujuan

Operator dapat memilih satu dari tiga jalur koneksi publisher: MQTT over TLS/TCP (`mqtts`), MQTT over WebSocket (`ws`), atau MQTT over secure WebSocket (`wss`). Pilihan bersifat saling eksklusif dan tidak mengubah payload, topic, atau perilaku publish.

## 3. Asumsi dan batasan istilah

"WebSocket listener MQTT" berarti listener WebSocket milik broker MQTT eksternal. Backend tetap menjadi publisher MQTT; ia membuka koneksi `ws://` atau `wss://`, lalu mengirim pesan MQTT melalui koneksi itu. Ini bukan raw WebSocket server baru dan bukan subscription/listener pesan masuk.

## 4. Scope

- Sediakan pilihan koneksi `mqtts`, `ws`, atau `wss` melalui konfigurasi environment; hanya satu transport aktif pada satu waktu.
- Pertahankan `mqtts` sebagai default agar konfigurasi lama tetap kompatibel.
- Izinkan konfigurasi path WebSocket broker, karena path listener bergantung pada broker (contoh umum `/mqtt`).
- Terus gunakan username/password opsional dan `MQTT_CA_FILE` untuk verifikasi sertifikat pada `wss`.
- Tampilkan jenis koneksi dan endpoint aman pada status MQTT dashboard/API; jangan tampilkan kredensial.
- Perbarui `.env.example` dan README dengan contoh konfigurasi.

## 5. Kontrak yang tidak berubah

- Payload tetap satu canonical sensor record per pesan.
- Topic tetap `MQTT_TOPIC_ROOT` yang sama untuk semua sensor.
- QoS tetap `0`; retain tetap `false`.
- Publish saat nilai sensor berubah; kirim snapshot seluruh sensor setelah koneksi/reconnect.
- Kegagalan MQTT tidak menghentikan simulasi atau transport lain.
- Verifikasi sertifikat TLS tetap aktif; tidak ada insecure fallback.

## 6. Konfigurasi usulan

Tambahkan:

| Variable | Nilai/default usulan | Makna |
|---|---|---|
| `MQTT_TRANSPORT` | `mqtts` | Pilihan tunggal `mqtts`, `ws`, atau `wss`; restart backend setelah perubahan |
| `MQTT_WS_PATH` | `/mqtt` | Path endpoint saat transport `ws`/`wss`; diabaikan untuk `mqtts` |

`MQTT_HOST`, `MQTT_PORT`, `MQTT_USER`, `MQTT_PASSWORD`, `MQTT_TOPIC_ROOT`, dan `MQTT_CA_FILE` tetap dipakai. `ws` mengirim tanpa enkripsi; dokumentasi harus membatasi pemakaiannya ke jaringan tepercaya. `wss` direkomendasikan untuk broker remote.

## 7. Kebutuhan fungsional

- **FR-01 — Pemilihan transport:** operator memilih satu nilai `mqtts`, `ws`, atau `wss` melalui `MQTT_TRANSPORT`; nilai kosong memakai `mqtts`, nilai tidak dikenal menghasilkan status konfigurasi error yang aman. Tidak ada publish duplikat melalui beberapa transport.
- **FR-02 — Endpoint WebSocket:** `ws`/`wss` memakai host, port, dan path terkonfigurasi; host harus hostname tanpa skema/port/path, path harus absolut dan tidak boleh memuat spasi, query, fragment, atau karakter kontrol.
- **FR-03 — Authentication/TLS:** kredensial yang ada tetap digunakan. `wss` memverifikasi chain sertifikat dan menerima CA khusus lewat `MQTT_CA_FILE` bila dikonfigurasi.
- **FR-04 — Observability:** health dan dashboard membedakan transport/protokol aktif serta status koneksi; tidak mengekspos password atau URL berkredensial.
- **FR-05 — Isolasi kegagalan:** gagal konek, publish, atau reconnect tidak menghentikan tick simulasi.

## 8. Acceptance criteria

1. Tanpa `MQTT_TRANSPORT`, backend tetap memakai `mqtts` seperti sekarang.
2. Masing-masing nilai `mqtts`, `ws`, dan `wss` memilih jalur koneksi yang sesuai; hanya satu koneksi publisher aktif.
3. Dengan `MQTT_TRANSPORT=ws` atau `wss`, backend membentuk koneksi ke listener pada host, port, dan path yang dikonfigurasi.
4. Pesan di `ws`/`wss` memakai topic, payload, QoS, retain, change detection, dan reconnect snapshot yang sama seperti koneksi `mqtts`.
5. `wss` menolak sertifikat tidak tepercaya/kedaluwarsa; CA khusus yang valid dapat dipakai.
6. Nilai transport/path invalid menghasilkan error konfigurasi yang jelas tanpa menampilkan secret.
7. Test mencakup default lama, validasi konfigurasi, pemilihan skema/path, publish, dan kegagalan koneksi tanpa menghentikan simulasi.
8. README memberi contoh `mqtts` dan `wss`, serta menjelaskan bahwa path harus cocok dengan konfigurasi broker.

## 9. Rencana implementasi setelah persetujuan

1. Tambah parsing dan validasi konfigurasi transport/path di `server/mqtt.ts`.
2. Pilih URL/protokol MQTT.js berdasarkan konfigurasi; pertahankan opsi reconnect, auth, CA, dan validasi TLS.
3. Tambah field transport/path non-secret ke tipe status dan konsumennya di `server/index.ts` serta `src/main.tsx`.
4. Tambah test unit konfigurasi dan perilaku publish; jalankan `npm test` dan `npm run build`.
5. Dokumentasikan environment variables dan contoh koneksi broker WebSocket di `.env.example` serta `README.md`.
6. Verifikasi manual terhadap broker yang menyediakan listener WebSocket; catat host, port, dan path sesuai broker target.

## 10. Di luar scope

- Menjalankan broker MQTT atau listener WebSocket baru di aplikasi.
- Menerima/subscription pesan MQTT dari broker.
- Mengubah schema sensor, topic, QoS, retain, atau mengirim melalui transport WebSocket non-MQTT.
- Halaman settings untuk mengganti konfigurasi saat runtime.

## 11. Keputusan yang perlu disetujui

- Setuju dengan interpretasi: koneksi publisher ke listener WebSocket pada broker MQTT eksternal, bukan membuat listener baru di aplikasi.
- Setuju `mqtts` tetap default, `wss` direkomendasikan, dan `ws` hanya untuk jaringan tepercaya.
- Pilih satu transport di `.env` memakai `MQTT_TRANSPORT=mqtts`, `MQTT_TRANSPORT=ws`, atau `MQTT_TRANSPORT=wss`; restart backend setelah perubahan.
- Setuju konfigurasi path WebSocket memakai `MQTT_WS_PATH`.
