# Rooftop Badminton — Plan

Game badminton casual 3D di browser. Lapangannya ada di atap gedung, waktunya sore (golden hour), dengan pemandangan kota.

> Dokumen ini sumber kebenaran untuk arah proyek. Kalau ada keputusan yang berubah, update di sini (bagian **Log keputusan** di bawah), jadi bisa dilanjut dari PC mana pun.

---

## 1. Referensi visual

Gambar ada di [`docs/reference/`](reference/):

| File | Isi |
|---|---|
| `01-perfect-hit.png` | Kamera di belakang pemain, teks "PERFECT!", penonton, bendera segitiga |
| `02-flip-scoreboard.png` | Close-up papan skor flip (papan teal, rel oranye, kaki kayu A-frame) |
| `03-hud-wide.png` | Wide shot: skyline, lampu string, kursi wasit, HUD skor + petunjuk tombol |
| `04-court-overview.png` | Overview lapangan, payung, tandon air, boombox |

**Penting:** referensinya dari game **pickleball** yang sudah ada (bola berlubang, tombol DRIVE/DINK). Yang kita ambil cuma **vibe**-nya: palet, cahaya, dan jenis properti rooftop. Karakter, HUD, papan skor, layout kota, dan nama semuanya **desain kita sendiri**. Jangan menyalin UI, karakter, atau aset referensi satu per satu.

### Ciri visual yang dikejar
- **Cahaya:** matahari rendah dari samping, bayangan panjang dan lembut, bayangan daun dan payung jatuh di lantai, sudut-sudut agak gelap (ambient occlusion), tone hangat agak pudar.
- **Palet:** teal `#2f6f68`-an, terakota `#c0643f`-an, krem, pasir. Gedung warnanya pink-beige dengan jendela kuning yang menyala. *(Kode warna masih perkiraan, nanti dikunci di M3.)*
- **Karakter:** chibi kayak mainan vinyl, kepala besar, topi. *(Dipakai: Kenney Animated Characters Protagonists, lihat log keputusan.)*
- **Properti:** tandon air, rumah tangga dengan pintu teal berjendela bulat, lampu string, bendera segitiga (oranye/teal/krem), payung, unit AC, pot terakota dengan tanaman, boombox, peti kayu, kursi wasit, papan skor flip, penonton yang duduk/berdiri di pinggir.
- **Kota:** beberapa lapis gedung bergaya (kubah, menara jam, tandon air di atap), makin jauh makin pudar oleh kabut hangat, ada burung terbang.
- **Kamera:** tetap, agak tinggi di belakang pemain, gaya siaran TV.
- **HUD:** pil skor di tengah atas dengan potret bulat kedua pemain, font tebal membulat dengan outline, petunjuk tombol berbentuk pil di kanan bawah.

Hampir 70% kesan "mahal" di referensi datang dari **cahaya yang di-bake**, bukan dari detail modelnya. Stack di bawah dipilih dengan fokus ke situ.

---

## 2. Stack

| Bagian | Pilihan | Alasan |
|---|---|---|
| Engine | **Three.js + TypeScript + Vite** (vanilla, tanpa React) | Jalan di browser, cocok buat portofolio, sama dengan proyek Chef Intern |
| Aset 3D | **Blender lewat script Python**, dijalankan headless (`blender -b -P script.py`) | Scene bisa dibuat ulang dari kode dan versinya tercatat di git |
| Pencahayaan | **Lightmap di-bake pakai Cycles** untuk semua yang diam. Satu directional light realtime cuma buat bayangan objek yang bergerak | Satu-satunya cara dapet cahaya selembut referensi dengan tetap 60 fps |
| Bayangan daun/payung | Tekstur "gobo" yang diproyeksikan ke lantai (di-bake atau decal) | Murah dan efeknya persis kayak referensi |
| Post-processing | `postprocessing` (pmndrs) + **N8AO**, bloom tipis buat lampu, tone mapping AgX, color grading hangat (LUT), vignette | Bikin hasil akhir terasa hangat |
| Kompresi aset | `@gltf-transform/cli` (meshopt + tekstur KTX2) | File kecil, cepat dimuat di HP |
| Fisika | **Ditulis sendiri**, tanpa physics engine | Lintasan kok cukup pakai rumus gaya hambat. Rapier/Cannon cuma nambah beban |
| Animasi | Rig chibi di Blender → GLB → `THREE.AnimationMixer` | |
| HUD/menu | HTML + CSS overlay. Font Google seperti **Lilita One** atau **Fredoka**, outline tebal lewat `paint-order` / `-webkit-text-stroke` | Gampang dibikin bubbly |
| Test | **Vitest** buat fisika, aturan, skor, dan AI | Logika game bisa dicek tanpa browser |
| Deploy | Cloudflare (static assets). Fase 2: Worker + Durable Object untuk online | |

**Yang tidak dipakai, dan alasannya:** Unity/Godot (build web-nya berat dan lambat dimuat), React Three Fiber (cuma satu scene, nggak butuh UI React), physics engine (berlebihan untuk satu kok).

---

## 3. Gameplay

### Kamera
Kamera siaran tetap di belakang sisi pemain, agak tinggi (kurang lebih 6–7 m di atas lantai, 9–10 m di belakang garis belakang, FOV ~40°). Cuma geser sedikit ke kiri-kanan mengikuti pemain. Lawan ada di seberang net.

### Kontrol (keyboard)
| Tombol | Aksi |
|---|---|
| `WASD` / panah | Gerak |
| `Shift` | Lari |
| `F` | **Smash.** Kalau kok tinggi di atas kepala → smash (dengan lompatan). Kalau rendah atau di belakang → clear tinggi ke belakang lapangan lawan. Juga servis tinggi |
| `Space` | **Drop.** Kalau dekat net → net shot. Kalau jauh → drop yang jatuh dekat net lawan. Juga servis pendek |
| `J` / `K`, `Z` / `X` | Alternatif untuk `F` / `Space` (main dengan tangan kanan atau tombol panah) |
| Arah gerak saat memukul | Mengarahkan kok ke kiri/kanan |

Zoom kamera: tombol − / + di kanan atas, scroll mouse/trackpad, pinch dua jari, atau tombol `-` / `=`. Zoom diingat browser (0.8–1.8; makin besar makin dekat, dan kamera makin mengikuti pemain).

Semua teks di game berbahasa Inggris (default), dikumpulkan di `src/ui/strings.ts`.

Kontrol sentuh (M6, sudah ada): joystick selalu terlihat di pojok kiri bawah (pindah ke titik jempol menyentuh di separuh kiri, kembali ke pojok saat dilepas; dorong jauh untuk lari), tombol **SMASH** dan **DROP** di kanan bawah. Pause, zoom, suara dan keluar ada di menu hamburger kanan atas. Muncul otomatis di layar sentuh (atau `?touch=1` untuk tes).

### Timing
- Ada **jendela pukul** ketika kok masuk ke bola jangkauan di sekitar pemain.
- Di tengah jendela → **PERFECT**: kok lebih cepat dan lebih akurat, ada efek teks dan partikel.
- Di pinggir jendela → pukulan lemah atau melenceng, kok bisa out.
- **Magnet kecil:** pemain otomatis bergeser sedikit ke arah kok saat ayun, supaya terasa casual. Kekuatannya di-tuning lewat playtest.

### Fisika kok
- Gaya hambat kuadrat: `a = g − k·|v|·v`, dengan `k = g / vt²`. Kecepatan terminal `vt ≈ 6.7 m/s`, jadi `k ≈ 0.22 /m`.
- Hasilnya kok melambat tajam lalu jatuh hampir tegak lurus. Ini yang bikin rasanya badminton, bukan tenis.
- Integrasi dengan fixed timestep (misalnya 120 Hz) supaya deterministik. Simulasi yang sama dipakai AI untuk memprediksi titik jatuh, dan nanti dipakai di mode online.
- Kecepatan pukul dikecilkan dari dunia nyata (smash asli bisa >80 m/s) biar tetap bisa dibaca mata. Angkanya di-tuning.
- Kok selalu berorientasi ke arah geraknya (gabus di depan).
- Tabrakan: lantai (rally selesai), net (kok jatuh di sisi pemukul), batas lapangan untuk menentukan in/out.

### Membaca posisi kok
Dari kamera jauh, kedalaman susah dibaca. Wajib ada:
- **Bayangan kok di lantai** (blob gelap yang selalu tepat di bawah kok)
- **Lingkaran titik jatuh** yang muncul saat kok mulai turun
- **Trail** tipis di belakang kok

### Lapangan
- Ukuran badminton ganda **13.40 × 6.10 m** (single 5.18 m). Footprint-nya kebetulan sama dengan lapangan pickleball di referensi.
- Garis servis pendek 1.98 m dari net. Area antara net dan garis servis pendek berwarna **terakota**, sisanya **teal**. Garis putih.
- Net **1.55 m** di tiang (1.524 m di tengah), jadi tiangnya lebih tinggi dari referensi.
- MVP: **single**. Ganda di fase 2.

### Aturan
- Rally point. **Default sampai 11**, opsi sampai 21. Selisih 2, maksimal 15 (atau 30 untuk mode 21).
- Servis dari kotak kanan saat skor server genap, kiri saat ganjil. Servis harus di bawah pinggang (cukup dicek tinggi kontak).
- Best of 1 atau best of 3, dipilih di menu.

### AI lawan
- Memakai simulasi kok yang sama untuk memprediksi titik jatuh, lalu bergerak ke sana.
- Level Easy / Normal / Hard dibedakan lewat: waktu reaksi, kecepatan gerak, peluang PERFECT, variasi pilihan pukulan, dan seberapa sering sengaja salah posisi.

---

## 4. Scene rooftop

- **Lantai atap:** beton krem/pasir dengan sedikit noda.
- **Dinding pembatas** setinggi pinggang di keempat sisi, dengan tutup bulat di atasnya.
- **Properti:** tandon air di kaki besi, rumah tangga dengan pintu teal, 2–3 tiang lampu string, bendera segitiga melintang di belakang lapangan lawan, payung + meja kecil, unit AC, pot terakota dengan tanaman, boombox di atas peti, kursi wasit, papan skor flip.
- **Penonton:** 15–20 karakter dari satu rig dengan variasi warna kulit, baju, dan topi. Duduk atau berdiri di pinggir. Animasi idle dan sorak saat ada poin.
- **Kota:** 3 lapis.
  1. Dekat: gedung bermodel dengan detail (jendela, tandon air, antena)
  2. Tengah: blok sederhana dengan instancing
  3. Jauh: kartu siluet / impostor
  - Jendela menyala lewat tekstur emissive.
  - Kabut hangat makin tebal ke arah jauh.
  - Langit: gradasi krem-oranye dengan awan tipis.
  - Burung lewat sesekali.
- **Cahaya:** matahari rendah dari kiri belakang (mengikuti arah bayangan di referensi), di-bake ke lightmap. Lampu string = emissive + bloom tipis.

---

## 5. HUD & UI

Semua desain sendiri, cuma mengikuti gaya umum referensi (hangat, bubbly, tebal).
- **Pil skor** di tengah atas dengan potret bulat pemain dan lawan, plus penanda siapa yang servis.
- **Papan skor flip 3D** di dalam scene yang ikut berganti angka dengan animasi flip.
- **Petunjuk tombol** berbentuk pil di kanan bawah.
- **Teks pukulan:** "PERFECT!", "SMASH!", "NICE!" yang memantul di atas net.
- **Menu:** judul, pilih mode (vs AI + level), pilih panjang match, setting grafis.
- **Layar hasil** di akhir match.

---

## 6. Game feel & audio

- **Hit-stop** 50–80 ms saat smash PERFECT.
- **Slow-mo** singkat saat match point.
- Kamera shake kecil saat smash.
- Partikel bulu saat kok dipukul keras.
- Suara: pukulan (beda untuk halus/keras/perfect), sepatu, kok jatuh, penonton bersorak, ambience kota (klakson jauh, angin, burung), musik santai lo-fi.

---

## 7. Struktur repo (rencana)

```
rooftop-badminton/
  blender/            # script Python Blender: build scene, properti, karakter, bake, export
  public/assets/      # GLB + lightmap hasil export (yang sudah dikompres)
  src/
    game/             # logika murni, tanpa Three.js: shuttle, court, rules, match, ai  (di-test Vitest)
    render/           # scene, kamera, lighting, post-processing, kota, loader aset
    entities/         # player, tampilan kok, penonton, papan skor
    ui/               # HUD, menu, CSS
    input/            # keyboard + sentuh
    audio/
  docs/
    PLAN.md           # dokumen ini
    reference/        # gambar referensi
```

Aturan main: `src/game/` tidak boleh import Three.js. Semua logika (fisika, aturan, AI) di sana supaya bisa di-test dan dipakai ulang oleh server di mode online.

---

## 8. Milestone

Centang kalau sudah selesai.

- [x] **M0 – Fondasi:** setup Vite + TS + Three.js + Vitest, pipeline Blender → GLB (satu script contoh berjalan), blockout rooftop dan lapangan, kamera siaran. *(Selesai 2026-11-28: `blender/build_blockout.py` → `public/assets/rooftop_blockout.glb`, pemain placeholder bisa digerakkan, cahaya matahari realtime sementara sampai bake di M3.)*
- [x] **M1 – Rally:** fisika kok, gerak pemain, 2 jenis pukulan, timing PERFECT, bayangan kok + lingkaran titik jatuh + trail. Bisa rally lawan "dinding". *(Selesai 2026-11-28: "dinding"-nya berupa feeder di sisi jauh yang membaca lintasan kok dan membalas dengan clear/drop. `?demo` membuat feeder memainkan kedua sisi.)*
- [x] **M2 – Match:** servis, skor, aturan, pindah sisi, AI 3 level. → **Game sudah bisa dimainkan.** *(Selesai 2026-11-28: menu awal, skor sampai 11/21 dengan deuce dan batas 15/30, best of 1/3, kotak servis kanan/kiri, servis fault, AI Mudah/Normal/Sulit, mode Latihan, layar hasil, pause dengan Esc.)*
- [x] **M3 – Look:** modeling semua properti di Blender, bake lightmap, gobo daun, post-processing, skyline kota. → **Tampilan setara referensi.** *(Selesai 2026-11-28: `blender/build_rooftop.py` membangun atap, properti, lampu gantung, bendera segitiga, dan kota berjendela, lalu bake cahaya di Cycles. Game menggambar hasil bake tanpa lighting, dengan bayangan realtime untuk pemain dan kok.)*
- [x] **M4 – Karakter:** chibi dengan rig dan animasi (idle, lari, ayun, smash lompat, menang, kalah), penonton, papan skor flip. *(Selesai 2026-11-28: karakter Kenney Protagonists dengan baju sporty dan topi, ayunan raket, selebrasi poin/menang/kalah, 13 penonton yang duduk/berdiri dan bersorak, papan skor flip yang angkanya membalik.)*
- [x] **M5 – Juice & audio:** hit-stop, slow-mo, partikel, kamera shake, semua suara dan musik. *(Selesai 2026-11-29: semua suara dibuat lewat Web Audio di kode, tanpa file. Pukulan per jenis, decit sepatu, net, kok jatuh, sorakan dan "ooh" penonton, chime poin, fanfare, papan skor, suasana kota, musik lo-fi. Hit-stop dan guncangan kamera saat smash, slow-mo di game/match point, bulu kok, debu, confetti.)*
- [x] **M6 – Polish:** menu, layar hasil, kontrol sentuh, setting grafis low/high, deploy ke Cloudflare. *(Selesai 2026-11-29: joystick + tombol SMASH/DROP + pause di layar sentuh, setting Graphics High/Low (Low otomatis di HP), statistik match di layar hasil, progres loading, favicon dan meta, deploy Cloudflare lewat `wrangler.jsonc`.)*

**Fase 2:** online 1v1 (room code, Worker + Durable Object; yang dikirim cuma event pukulan dan kedua client mensimulasikan lintasan yang sama, server memvalidasi dan menghitung skor), mode ganda, varian rooftop senja/malam (set lightmap kedua), angin sebagai modifier.

---

## 9. Target performa

- 60 fps di laptop biasa, 30+ fps di HP menengah.
- Total download awal < 15 MB.
- Setting **low**: shadow map lebih kecil, AO mati, bloom mati, penonton lebih sedikit.
- Semua yang diam: merged geometry atau instancing, satu material per atlas sebisa mungkin.
- Buang (`dispose`) geometry, material, dan tekstur saat ganti scene supaya tidak bocor memori GPU.

---

## 10. Risiko

1. **Kualitas karakter chibi.** Membuatnya lewat script Blender bisa, tapi hasil terbaiknya kalau ada sentuhan tangan. Cadangan: base model CC0 yang di-stylize.
2. **Bayangan realtime di HP.** Solusinya setting low.
3. **Game feel.** Jendela timing, magnet, dan kecepatan kok harus di-tuning lewat playtest, bukan cuma angka di atas kertas.
4. **Ukuran lightmap.** Atur resolusi per objek dan kompres ke KTX2.

---

## 11. Pertanyaan terbuka

- Proporsi karakter: chibi penuh (kepala ±1/2 tinggi badan) atau semi-chibi (±1/3)?
- Nama karakter dan jumlah karakter yang bisa dipilih.
- Musik: bikin sendiri, atau pakai musik bebas royalti?

---

## 11b. Usulan upgrade pasca-M6 (belum dikerjakan, tunggu persetujuan)

Hasil audit 2026-11-29. Yang kecil sudah langsung diperbaiki (lihat log). Ini sisanya, urut dari dampak terbesar.

**U1 – Unduhan lebih ringan (sedang, ±½ hari).** Saat ini ±5,8 MB: `rooftop.glb` 3,8 MB (103 ribu vertex tanpa kompresi), 3 tekstur bake JPEG 1,6 MB, three.js 165 KB gzip. Rencana: kompres geometri dengan meshopt (`gltf-transform` di langkah build, `MeshoptDecoder` di loader) → target glb < 1 MB; tekstur bake ke WebP (atau KTX2) → ±40% lebih kecil; font Fredoka di-host sendiri. Target total < 3 MB. Ukur: waktu loading di 4G lambat (throttle) sebelum/sesudah.

~~**U2 – Resolusi adaptif**~~ *(selesai 2026-11-29, lihat log)*. **U2 – Resolusi adaptif (kecil–sedang, ±2 jam).** Pixel ratio turun otomatis (1,5 → 1,25 → 1) kalau rata-rata frame > 20 ms selama 3 detik, naik lagi kalau lega. Menjaga 60 fps di HP yang lemah tanpa pemain harus ganti setting.

~~**U3 – Pengalaman HP**~~ *(selesai 2026-11-29 kecuali uji HP asli, lihat log)*. **U3 – Pengalaman HP (sedang, ±½ hari).** Tombol fullscreen di menu hamburger (Fullscreen API + kunci orientasi landscape di Android), manifest PWA + ikon supaya bisa "Add to Home Screen", getar halus saat memukul (Android). Uji di HP asli (iPhone + Android) — perlu bantuan user.

~~**U4 – Onboarding**~~ *(selesai 2026-12-01, lihat log)*. **U4 – Onboarding (sedang, ±1 hari).** Tutorial singkat di rally pertama: "tekan saat kok mendekat", contoh PERFECT, servis tinggi vs pendek. Bisa dilewati, muncul sekali.

**U5 – Penonton lebih hemat (kecil, hanya kalau U2/uji HP menunjukkan perlu).** *(sebagian 2026-12-04: topi penonton jadi satu mesh, lihat log)* 13 penonton = 13 mesh skinned + bayangan. Di laptop bukan bottleneck; di HP bisa: animasi penonton jauh di-update setengah frame rate, bayangan penonton dimatikan di Low.

**U6 – Fitur besar (besar, masing-masing beberapa hari, perlu keputusan desain dulu).** (a) Ganda 2v2 lawan AI (dua AI rekan/lawan, aturan servis ganda, kamera lebih lebar). (b) Progres: unlock outfit/topi dari kemenangan, tantangan harian. (c) Multiplayer online (perlu server realtime, mis. Cloudflare Durable Objects; paling besar dan berisiko karena simulasi harus sinkron).

**Aksesibilitas kecil (kecil).** Outline fokus untuk navigasi keyboard, `prefers-reduced-motion` mematikan guncangan kamera dan slow-mo.

## 11c. Fase 2 – Ganda, room & pilih karakter (rencana, menunggu persetujuan)

Keputusan user (2026-12-01): room punya **4 kursi, kursi kosong diisi AI**; di ganda kamu mengontrol **satu pemain tetap**; karakter **Chef Intern dipakai, gaya Kenney tetap jadi opsi A/B**; alurnya **pilih Single atau Ganda → masuk room → pilih karakter di room**.

### Alur pemain
1. **Menu utama:** `Singles` (1 lawan 1) atau `Doubles` (2 lawan 2), plus `Join room` (ketik kode 4 huruf). Practice dan tutorial tetap ada.
2. **Room (lobby):** langsung dibuat dengan kode 4 huruf (alfabet tanpa huruf mirip, seperti Chef Intern) dan tombol *Copy invite link* (`?room=KODE`).
   - **Kursi:** Singles = 2 kursi, Doubles = 4 kursi (Tim kamu / Tim lawan). Klik kursi kosong untuk pindah. Kursi kosong = **AI** dengan chip level (Easy/Normal/Hard).
   - **Pengaturan match:** poin (11/21) dan jumlah game, sama seperti menu sekarang.
   - **Pilih karakter:** grid potret + nama pemain (disimpan di browser).
   - Siapa pun di room bisa menekan **Start**.
3. **Match:** setelah selesai, kembali ke room yang sama (bisa ganti kursi/karakter lalu main lagi).

Main sendirian tetap **tanpa lag**: kalau hanya ada satu manusia di room, match dijalankan di browser sendiri. Server baru dipakai kalau ada orang lain yang masuk ke room.

### D1 – Ganda melawan AI (offline dulu, ±4–5 hari) — *selesai 2026-12-01, lihat log*
- **Simulasi:** `Rally` diubah dari satu pemain per sisi jadi tim berisi 1–2 pemain. Aturannya tetap "satu tim tidak boleh memukul dua kali berturut-turut". Yang memukul adalah pemain tim itu yang mengayun.
- **Aturan ganda (BWF):**
  - Garis samping ganda; garis servis panjang 0,76 m dari belakang.
  - Server pindah kotak servis setiap timnya menang poin.
  - Penerima adalah pemain di kotak diagonal.
  - Kalau tim server kalah, servis pindah ke tim lawan, dan pemain yang servis ditentukan oleh skor tim itu (genap = kotak kanan).
  - Semua aturan ini di `match.ts` + test.
- **AI tim:**
  - Formasi **menyerang** (depan-belakang) setelah timnya smash/drop, dan **bertahan** (sejajar kiri-kanan) setelah mengangkat bola.
  - Siapa yang mengambil kok: pemain yang raketnya paling dekat dengan titik kontak, dengan ambang supaya tidak rebutan.
  - AI partner **mengalah** kalau kok terjangkau oleh pemain manusianya.
- **Kamera & HUD:**
  - Kamera sedikit lebih lebar di mode ganda.
  - Lingkaran kuning di kaki pemain kamu, nama kecil di atas pemain lain.
  - Papan skor per tim.
  - Indikator siapa server dan siapa penerima saat servis.
- Hasil yang bisa dicoba: ganda di satu perangkat lewat menu lama, sebelum lobby jadi.

### D2 – Alur menu & room lokal (±2 hari) — *selesai 2026-12-01, lihat log*
- Menu Singles/Doubles → layar room (kursi, AI, pengaturan, pilih karakter, Start) → match → kembali ke room.
- Kode room sudah tampil, tapi belum bisa dimasuki orang lain (kodenya baru aktif di D4).
- Tutorial tetap muncul sekali sebelum match pertama.

### D3 – Karakter Chef Intern versi badminton (±3–4 hari) — *selesai 2026-12-01, lihat log*
- **Salin dari Chef Intern:**
  - 4 model KayKit Adventurers (Knight, Barbarian, Mage, Rogue; CC0, ±0,5 MB per model).
  - Kepala dan ekor hewan (Pip, Ginger, Bruno, Hopper, Waddles, Rusty, Truffle, Peanut, Icy) beserta script pembuatnya.
  - Pembuat potret (`portraits.ts`).
- **Disesuaikan:**
  - Jaket koki dicat ulang jadi **jersey + celana pendek** dengan warna tim (tim kamu teal, lawan terakota).
  - Topi koki diganti **headband**. Icy tetap memakai mahkotanya.
  - **Raket dipasang di `handslot.r`.**
- **Animasi:**
  - KayKit punya Idle, Running, Cheer, Interact dan ayunan pedang (`1H_Melee_Attack_Chop`).
  - Ayunan raket memakai pose lengan dari kode yang sudah ada, lewat *adapter rig* yang memetakan nama tulang Kenney ke KayKit (`upperarm.r`, `lowerarm.r`, `hand.r`).
  - Lompat smash dan selebrasi juga dari kode.
- **Opsi A/B:** menu Characters jadi: **Chef Intern crew** (default baru) / Classic / Sporty / Chibi. Gaya Kenney tidak dihapus.
- Penonton bisa campur karakter Chef Intern supaya lebih bervariasi (opsional, cek performa di HP).

### D4 – Room online (±7–10 hari) — *selesai 2026-12-01, lihat log*
- **Server:** Cloudflare Worker + satu **Durable Object per kode room**, pola yang sama dengan Chef Intern:
  - WebSocket dengan hibernation.
  - Kursi bisa diklaim lagi lewat id tab.
  - Grace 10 detik saat pemain terputus; setelah itu kursinya diambil alih AI.
  - `wrangler.jsonc` dapat `main` + binding DO.
  - `npm run dev` menjalankan Vite + `wrangler dev` (proxy `/ws/*`).
- **Server yang memutuskan:** server menjalankan simulasi yang sama (`src/game`, sudah murni tanpa Three.js) dan AI-nya.
- **Sinkronisasi:**
  - Posisi pemain dikirim ±20×/detik dan dihaluskan di client.
  - Pemain sendiri diprediksi di client (input + ack, seperti Chef Intern).
  - **Kok disinkronkan lewat event pukulan** (posisi, kecepatan, tick). Tiap client menghitung lintasannya sendiri, jadi kok terbang mulus walau update jarang.
- **Kompensasi lag untuk timing:** tombol pukul dikirim beserta tick yang dilihat client, lalu server menilai kontak pada tick itu (mundur maks. ±150 ms). Ini memungkinkan karena lintasan kok bisa dihitung pasti dari pukulan terakhir. Jendela PERFECT jadi adil untuk tiap pemain meski ping-nya beda.
- **Tampilan per tim:** client tim lawan memutar tampilan 180°, jadi **setiap pemain selalu melihat dari belakang timnya sendiri**. Kamera dan kontrol tidak terbalik.
- Online tidak ada pause; menu hamburger tetap bisa dibuka.

**Yang dibangun di D4 (ringkas):**
- `src/server/index.ts`: Worker + Durable Object `RoomHost` per kode. Room dan pemilik kursi (cid per tab) disimpan di storage SQLite DO, jadi room tetap ada walau objeknya tidur. Room yang kosong (semua orang pergi > 10 detik, atau keluar lewat Home) dihapus dan kodenya bebas lagi.
- `src/net/host.ts`: menjalankan match di server. Input tiap orang diterapkan **tepat di tick yang disimulasikan browser-nya**; tekan yang telat tetap dihitung di tick berikutnya. Server mengirim state ±30×/detik (±760 byte).
- `src/net/predict.ts`: browser berjalan sedikit di depan server (RTT + 3 tick), jadi tombolmu langsung terasa. Saat state server datang, game kembali ke state itu lalu memutar ulang inputmu; selisih posisi dihaluskan ±80 ms. Pukulan dan miss milikmu tampil seketika; semua kejadian lain dari server.
- `src/net/online.ts`: koneksi, ping, reconnect otomatis dalam masa tunggu, dan kembali ke room yang sama setelah reload.
- `Game` sekarang bisa dimainkan manusia di kursi mana pun (`humans`), bisa di-snapshot/restore, dan bisa menyerahkan kursi ke AI di tengah match.

**Beda dari rencana awal:**
- Kompensasi lag dilakukan dengan menjalankan browser di depan server (input sampai sebelum tick-nya dimainkan), bukan dengan memundurkan server 150 ms. Hasilnya sama-sama adil untuk timing, tapi server tidak perlu rollback.
- Seluruh match (bukan hanya kok) diprediksi di browser dari snapshot server.
- Belum ada voice chat / emote.

### D5 – Uji bersama & polish (±2 hari) — *bagian lokal selesai 2026-12-01, lihat log; uji di HP asli dan di deploy menyusul*
- Main 2–4 orang di HP asli dan laptop: ping tinggi, keluar-masuk room, kursi diambil alih AI, performa 4 pemain + penonton di HP (penonton dikurangi di Low kalau perlu).

**Total ±3–4 minggu.** Tiap D bisa dimainkan, di-merge, dan di-deploy sendiri.

### Risiko
- **Timing lewat internet:** dimitigasi dengan kompensasi lag. Dengan ping > 200 ms tetap terasa, jadi tampilkan ping di meter FPS.
- **Rig KayKit tidak punya animasi lompat/smash:** dibuat di kode seperti sekarang.
- **Performa HP:** 4 pemain skinned + 13 penonton. Ukur di D3, kurangi penonton kalau perlu.
- **Biaya Durable Objects:** room kecil dan pendek, masih dalam batas gratis untuk pemakaian wajar.

### Pertanyaan terbuka (bisa diputuskan sambil jalan)
- Seberapa agresif AI partner (sering mengambil kok di tengah, atau lebih banyak memberi ke kamu)?
- Perlu chat cepat/emote di room? (Voice chat seperti Chef Intern bisa menyusul.)

## 11d. Fase 3 – Cup / turnamen (disetujui 2026-12-03; C1–C3 selesai; cup online lewat lobby 2026-12-04)

Permintaan user (2026-12-02): sistem **Cup** yang bisa dimainkan **melawan AI** maupun **online**, dengan bagan **standar internasional**.

### Format bagan (mengikuti BWF)
- **Sistem gugur (knockout)** seperti turnamen BWF World Tour. Kalah sekali langsung keluar.
- **Jumlah peserta bebas 2–16 (seperti cup di PES, permintaan user):** bagan dibulatkan ke 2/4/8/16 garis dan sisanya bye. Contoh: 3 peserta → bagan 4, unggulan 1 bye langsung ke final dan dua lainnya main semifinal; 11 peserta → bagan 16 dengan 5 bye.
- **Unggulan (seeding) dengan aturan penempatan BWF:**
  - Unggulan 1 di paling atas bagan, unggulan 2 di paling bawah.
  - Unggulan 3–4 diundi ke dua perempat sisanya.
  - Di bagan 16, unggulan 5–8 diundi ke perdelapan yang belum berisi unggulan.
  - Peserta lain diundi acak ke slot sisanya.
  - Jadi unggulan 1 dan 2 baru bisa bertemu di final.
- **Bye:** kalau peserta kurang dari ukuran bagan (misalnya 6 orang di bagan 8), slot kosong jadi bye. Bye diberikan ke unggulan teratas dulu, sesuai aturan BWF.
- **Unggulan ditentukan dari level:** AI Hard > Normal > Easy. Pemain manusia bisa memilih "jadi unggulan" atau ikut diundi.
- **Skor:** default best of 3 game × 21 poin, seperti BWF. Bisa disingkat (1 game × 11) untuk cup cepat.
- **Opsi kedua (bisa menyusul):** fase grup lalu gugur, seperti BWF World Tour Finals: 2 grup × 4 orang round-robin, juara dan runner-up grup lolos ke semifinal.

### Alur pemain
1. Home → **Cup**: pilih Singles/Doubles, ukuran bagan (8/16), panjang match, level lawan (campuran atau semua Hard), dan karakter.
2. **Halaman bagan:**
   - Laptop: pohon bagan penuh dengan potret, nama, unggulan, dan skor.
   - HP: satu babak per layar, digeser ke samping.
   - Match berikutnya disorot, lalu tekan Play.
3. **Match di cup** memakai match biasa. Papan skor menampilkan babak ("Quarter-final").
4. **Sesudah tiap match:** match AI vs AI lain di babak itu diselesaikan, lalu bagan beranimasi mengisi pemenang.
5. **Hasil akhir:**
   - Juara: trofi, confetti, dan selebrasi di lapangan.
   - Gugur: pilih "Lihat sampai selesai" (sisa bagan disimulasikan, juara diumumkan) atau keluar.
6. **Progres cup offline disimpan di browser**, jadi bisa dilanjutkan nanti.

### Cup melawan AI (offline)
- Kamu satu peserta; sisanya karakter AI dengan level berbeda.
- Match AI vs AI tidak dimainkan secara visual. Hasilnya **disimulasikan cepat dengan simulasi game yang sama** (`src/game`, tanpa render, beberapa ratus kali lebih cepat dari waktu nyata), jadi skornya realistis dan level benar-benar berpengaruh.

### Cup online
- Cup dibuat dari room. Teman join dengan kode seperti biasa. Slot kosong di bagan diisi AI.
- Server (Durable Object room) menyimpan bagan dan menjalankan **beberapa match sekaligus**: tiap match yang melibatkan orang berjalan di server seperti match online sekarang. Match AI vs AI disimulasikan di server.
- Orang yang sedang menunggu (match-nya sudah selesai, atau sudah gugur) melihat **bagan live**, dengan skor match lain yang terus berjalan. Menonton match lain secara langsung (mode penonton) bisa jadi tahap berikutnya.
- Putus koneksi: aturan seperti sekarang. Kursi ditunggu 10 detik, lalu AI meneruskan; kalau AI menang, AI yang maju di bagan.
- Bagan dan hasil disimpan di storage DO, jadi cup tetap jalan walau ada yang reload.

### Tahapan (masing-masing bisa dimainkan dan di-merge sendiri)
- **C1 – Model cup murni (±2–3 hari) — *selesai 2026-12-03, lihat log*:** `src/game/cup.ts` berisi pembuatan bagan + unggulan + bye sesuai BWF, maju babak, nama babak, dan simulasi cepat AI vs AI. Semua dites (penempatan unggulan, bye, unggulan 1–2 hanya bisa bertemu di final, hasil simulasi sesuai level).
- **C2 – Halaman bagan & alur cup offline (±3–4 hari) — *selesai 2026-12-03, lihat log*:** menu Cup, halaman bagan (laptop dan HP), match cup, animasi hasil, trofi/selebrasi juara, simpan dan lanjutkan progres.
- **C3 – Cup online (±5–7 hari) — *selesai 2026-12-03, lihat log*:** bagan di server, beberapa match bersamaan per room, bagan live untuk yang menunggu, aturan putus koneksi dan reload, pesan dan uji kasus salah.
- **C4 – Uji & polish (±2 hari):** uji dengan beberapa tab dan simulasi lag, performa di HP, teks, dan suara (fanfare final).

**Total ±2–2,5 minggu.** C1–C2 sudah bisa dimainkan sendiri sebelum versi online jadi.

**Catatan untuk C2:** simulasi match penuh (best of 3 × 21) butuh ±0,14 detik (singles) / ±0,24 detik (ganda) di laptop, jadi satu babak R16 ganda ±1,7 detik dan lebih lama di HP. Simulasi di browser harus dicicil per frame (atau di Web Worker), misalnya saat kamu bermain atau dengan animasi "match lain sedang berjalan", supaya layar tidak macet.

### Keputusan user (2026-12-03)
Ikut semua usulan: sistem gugur dengan unggulan BWF dulu (fase grup menyusul), match AI vs AI cukup hasil simulasi cepat, dan cup online dengan match bersamaan + bagan live. Tambahan: jumlah peserta bebas mulai dari 2, tidak harus 8/16.

## 12. Log keputusan

| Tanggal | Keputusan |
|---|---|
| 2026-12-04 | **Uji beban & audit performa.** *Server:* skrip `scripts/load-test.mjs` membuka N bot WebSocket (lobby → ready → start → main sampai juara). Ketemu **bug badai pesan**: tiap `matchReady` menyiarkan seluruh bagan ke semua orang, juga kalau orangnya sudah ready; bot yang mengulang ready membuat server lokal mentok ±97% CPU dan state match berhenti mengalir. Sekarang ready yang diulang (match dan lobby, juga nama yang sama) diabaikan, dites. Hasil setelahnya: cup singles 12 orang (bagan 16, 8 match bersamaan) selesai tanpa masalah, jeda state p50 35 ms / p99 40 ms, ±17 KB/s per pemain; ganda 12 orang (6 tim) ±19 KB/s; simulasi di proses: 16 orang ±0,1% satu core. *Browser (Chrome headless, M1):* (1) empat elemen HUD (timing ring, kontrol sentuh, label servis otomatis, "Best") ditulis ulang tiap frame walau nilainya sama → hitung ulang style/layout 60×/detik; sekarang hanya ditulis kalau berubah. (2) Halaman Cup setup/lobby menutupi scene tapi scene dirender 60 fps penuh; sekarang dibatasi 20 fps (bagan 30 fps, simulasi match AI tetap secepat sebelumnya), resolusi adaptif tidak ikut turun karenanya. (3) Kepala hewan/Icy, rok, ekor, topi penonton, headband dan raket terdiri dari banyak potongan kecil (kepala hewan ±45, Icy 23 material), masing-masing draw call sendiri, dua kali dengan bayangan. Potongan yang menempel kaku digabung saat dimuat: warna/roughness/metalness/glow pindah ke atribut per vertex (satu material bersama), tampilan sama. Hasil: mesh terlihat 175 → 98, yang ikut bayangan 136 → 58; draw call/detik home 17,6k → 10,4k, match 11,8k → 8,0k, setup Cup 17,6k → 3,5k; main thread di match 21% → 17%; heap naik-turun tanpa tren (tidak bocor). Belum: uji di HP asli dan di server live dengan banyak orang sungguhan |
| 2026-11-28 | Plan v1 dibuat: konsep rooftop badminton sore hari |
| 2026-11-28 | Plan v2 setelah melihat referensi: Three.js + TS + Vite, aset dari script Blender, cahaya di-bake |
| 2026-11-28 | Golden hour **tetap** (bukan siklus sore→malam) karena cahayanya di-bake. Senja/malam jadi varian di fase 2 |
| 2026-11-28 | Kamera siaran tetap, 3 tombol (Shift / Z / X), default sampai 11 poin, vs AI dulu, online di fase 2 |
| 2026-11-28 | Repo terpisah: `rooftop-badminton` |
| 2026-11-28 | Ukuran dan warna disimpan di `shared/court.json`, dibaca oleh TypeScript dan script Blender, jadi game dan aset tidak pernah beda ukuran |
| 2026-11-28 | Skill Blender dari `arjun988/blender-skills` (MIT), 26 skill yang relevan, disalin ke `.claude/skills/`. Skill-nya ditulis untuk Blender MCP; di sini dipakai sebagai panduan, sedangkan eksekusinya lewat script headless. `kevinbadi/blender-skills` tidak dipakai (fokus video produk, butuh addon MCP + API Meshy, tanpa lisensi) |
| 2026-11-28 | Dev server di port **5190** (5180 dipakai proyek lain) |
| 2026-11-28 | **Timing pukulan (M1):** kontak terjadi 0.125 s setelah tombol ditekan. Kualitas dihitung dari jarak kok ke "titik manis" raket: jarak ke samping + selisih dari tinggi ideal (power 1.8 m, lompat 2.6 m, halus 1.5 m, net 0.9 m) dengan bobot 0.6. PERFECT ≤ 0.32 m, GOOD ≤ 0.72 m, WEAK ≤ 1.15 m, lebih dari itu meleset. Untuk kok yang jatuh, jendela PERFECT sekitar 0.1–0.2 s |
| 2026-11-28 | Pukulan dipilih otomatis: `Z` = smash kalau kontak ≥ 1.85 m (lompat kalau perlu), selain itu clear. `X` = net shot kalau ≤ 2.7 m dari net, selain itu drop. Tahan kiri/kanan saat memukul untuk mengarahkan ke garis samping. `J`/`K` jadi alternatif `Z`/`X` |
| 2026-11-28 | Lintasan dihitung dengan solver: untuk tiap sudut yang dicoba, kecepatan dicari dengan bisection sampai jatuh di target dan lolos net. Prediksi dan simulasi memakai langkah 1/120 s yang sama, jadi titik jatuh yang ditampilkan selalu tepat |
| 2026-11-28 | Pemain dibantu bergeser sedikit (≤ 2.2 m/s, maks 1.3 m) ke arah kok selama ayunan. Bisa dikurangi kalau terasa terlalu mudah |
| 2026-11-28 | **Pindah sisi (M2):** pemain manusia selalu di sisi dekat kamera, jadi ganti lapangan antar-game ditiadakan (tidak ada pengaruhnya ke gameplay). Yang berpindah adalah kotak servis: kanan saat skor server genap, kiri saat ganjil. Server dan penerima ditempatkan otomatis dan diam sampai kok diservis |
| 2026-11-28 | Servis selalu tepat sasaran (tidak ada jitter) dan aturan "di bawah pinggang" otomatis terpenuhi karena kok dipegang setinggi 0.95 m. Servis fault terjadi kalau kok jatuh di luar kotak servis penerima |
| 2026-11-28 | **Karakter:** pakai [Kenney Animated Characters Protagonists](https://kenney.nl/assets/animated-characters-protagonists) (CC0): satu model rigged, 4 skin PNG (+ sumber SVG yang bisa diedit), clip idle/run/jump. Kenney Mini Characters sempat dicoba tapi tidak dipakai (pilihan user). Sumbernya di `assets-src/`, dikonversi oleh `blender/build_characters.py` jadi `public/assets/characters/protagonist.glb` |
| 2026-11-28 | Rig di file animasi punya rest pose berbeda (lengan turun) dari rig model (T-pose), jadi clip di-*retarget* saat build: tiap tulang model menyalin rotasi world tulang kembarannya, lalu di-bake. Material FBX datang dengan alpha 0, jadi dipaksa opaque |
| 2026-11-28 | Pack tidak punya animasi ayunan raket, jadi lengan kanan dianimasikan di kode di atas clip: tiap fase ayunan = arah lengan atas + lengan bawah relatif badan, tulangnya diputar ke arah itu. Raket ditempel mengikuti lengan bawah. Smash memutar clip `jump` |
| 2026-11-28 | **Look (M3):** cahaya statis di-bake di Cycles (GPU Metal) ke 3 tekstur 2048 px: `Floor` (lantai + lapangan), `Structure` (dinding, rumah tangga, tandon), `Props` (perabot, tanaman, tiang). Isinya warna + matahari + langit + pantulan + bayangan lembut + bayangan daun. Di game objek itu digabung per grup dan digambar `MeshBasicMaterial` (unlit) dengan `BAKE_GAIN` 1.6, karena PNG 8-bit di-bake sedikit gelap supaya tidak clip |
| 2026-11-28 | Bayangan daun berasal dari pohon "bayangan saja" di luar atap, searah matahari. Pohon itu ikut saat bake tapi tidak diekspor. Arah matahari Blender harus sama dengan `SUN_DIRECTION` di `stage.ts` supaya bayangan pemain (realtime, jatuh di lapisan `ShadowMaterial`) searah dengan bayangan bake |
| 2026-11-28 | Post-processing pakai `postprocessing` 6.39.6: bloom (lampu dan jendela), tone mapping AgX, grading hangat buatan sendiri (split toning + saturasi sedikit turun), vignette, SMAA. N8AO dicoba tapi tidak cocok dengan three r187 (memakai `WebGLMultipleRenderTargets` yang sudah dihapus); AO statis sudah ada di bake. `?low` mematikan bloom dan SMAA |
| 2026-11-28 | Kota: blok dengan tekstur jendela (4 warna dinding, ±27% jendela menyala dengan emissive), mahkota bertingkat, tandon air, antena, kubah, menara jam, dan dua menara bertingkat. Blok dekat sengaja di bawah atap supaya atap terasa tinggi. Lampu gantung tidak dipasang melintang di sisi dekat kamera |
| 2026-11-28 | **M4:** baju sporty dibuat dengan mengecat ulang atlas skin Kenney per area (baju polos tanpa motif, celana dengan lipatan dipertahankan, sarung tangan jadi tangan, aksen sepatu, warna kulit dan rambut) lewat `blender/build_skins.py` (numpy di Blender). Spesifikasi outfit di `shared/characters.json`. Topi baseball dibuat di kode dan ditempel ke tulang kepala |
| 2026-11-28 | Penonton: 13 orang dari model yang sama dengan 8 outfit dan warna topi berbeda (dua dari tiga pakai topi): duduk di bangku, kursi payung dan kursi wasit (pose duduk diatur di tulang kaki, karena pack tidak punya animasi duduk), atau berdiri dekat dinding. Bersorak saat poin (lebih heboh untuk poin pemain dan akhir game), yang berdiri ikut melompat |
| 2026-11-28 | Selebrasi pemain: angkat raket saat menang poin; di akhir match pemenang melompat dengan dua tangan terangkat, yang kalah menunduk. Papan skor flip memakai kartu `CanvasTexture` di atas panel papan yang di-bake, membalik saat angka berubah (mode latihan: rally dan rekor) |
| 2026-12-04 | **Cup online lewat lobby di halaman Cup (masukan user: alur lewat room terlalu memutar).** Keputusan user: mode Cup di room dihapus; bagan diundi saat Start; tiap match tetap hitung mundur + tombol Ready (kalau semua pemain match itu Ready, langsung mulai). **Alur:** home → Cup → pilih **Solo** atau **With friends** → *Create lobby* (kode + *Copy invite link*). Kartu Cup selalu membuka setup; cup solo yang masih berjalan dilanjutkan lewat kartu *Continue your cup*. **Lobby** (`src/game/lobby.ts`, murni + 5 test): host (pembuat; pindah ke orang berikutnya kalau host keluar), daftar pemain dengan status Ready, singles sampai 16 orang / ganda sampai 12 tim; di ganda orang membentuk tim berdua (*Join* di kartu tim, *Play on my own team* untuk pisah; sendirian = partner AI); nama & karakter (unik antar-orang) dipilih tiap orang; pengaturan cup hanya host, dan setiap perubahan pengaturan mereset Ready semua orang; host *Start the cup* aktif kalau semua orang lain Ready. Peserta = tim orang + AI sampai jumlah bagan; undian saat Start. Di server, tiap orang di lobby punya id pendek sendiri (cid tab tidak pernah dikirim ke orang lain). **Ready per match** (runner): saat hitung mundur, dok bagan menampilkan tombol *Ready*; "✓ Ready · 1 of 2" sampai semua siap, lalu match langsung mulai (diuji: 50 ms setelah Ready kedua, sisa hitung mundur 4 detik). Setelah juara: *Back to the lobby*, lobby terbuka lagi untuk cup berikutnya. Join lewat kotak kode di home/link membuka lobby. **Bug dari uji yang diperbaiki:** hasil final tidak terkirim (hasil tiap match cup sekarang langsung dikirim); halaman tidak pindah ke bagan saat Start (status lobby "playing" kini dikirim ke semua); setelah server restart bagan cup yang terputus menahan Start (hanya cup yang sudah ada juaranya yang dimuat ulang, dan hanya cup yang dimulai di instance itu yang dihitung berjalan). Diuji dengan dua tab (lobby, tim ganda, Ready, Start, match satu tim, juara, kembali ke lobby, cup kedua) dan tampilan laptop + HP |
| 2026-12-03 | **Perbaikan halaman Cup (laporan user).** (1) *Leave cup* tidak bisa: tombolnya memakai `confirm()` bawaan browser yang bisa diblokir (termasuk di panel browser aplikasi); sekarang konfirmasi muncul di bar atas ("Leave this cup for good? · Leave · Stay"). (2) Hamburger menabrak bar atas: bar atas Cup sekarang menyisakan ruang di kedua sisi (lebar maks. 100% − 140 px), dan saat meter FPS menyala panel kanan/bagan turun di bawahnya (kelas `perf-on` di body dari `PerfMeter`). (3) Garis bagan: dulu hanya potongan pendek; sekarang garis siku sungguhan — tiap match dari pasangan yang sama disambung garis ke tengah celah, garis tegak menyatukan pasangan, lalu lurus ke match babak berikutnya, final lurus ke kolom juara. Match tetap sejajar dengan dua match asalnya karena tiap slot berbagi tinggi kolom. Pratinjau bagan di setup memakai garis yang sama (lebih tipis). Diuji dengan klik sungguhan (Leave → Stay, Leave → Leave), laptop dan HP |
| 2026-12-03 | **Setup Cup jadi halaman penuh (masukan user: "jangan cuma popup").** Laptop: tiga panel — kiri panel Cup (trofi, penjelasan, daftar fitur, chip "Playing as" dengan potret), tengah pilihan sebagai kartu besar berketerangan (Event: Singles "One against one" / Doubles "You and a computer partner"; jumlah pemain/tim dengan stepper besar + ukuran bagan dan bye; Matches: Quick/Classic/Full; Rivals: Mixed/Easy/Normal/Hard dengan keterangan), kanan **pratinjau bagan live** (bagan mini dari model cup yang sama: babak, posisi unggulan 1–4, bye, kolom juara) yang berubah saat jumlah pemain diganti; dok bawah berisi ringkasan pilihan + *Make the draw* (Enter juga). Tablet: tiga panel lebih ramping, kartu dua kolom. HP portrait: semua bertumpuk dan di-scroll, *Make the draw* tetap di dok bawah. HP landscape: pilihan dan pratinjau berdampingan tanpa panel kiri. Diperiksa di 1366×800, 768×1024, 812×375 dan HP portrait (posisi panel, tidak tumpang tindih, tombol bisa diklik) |
| 2026-12-03 | **Perbaikan Cup (laporan user: tombol setup Cup tidak bisa diklik).** Lapisan HUD sengaja tidak menerima klik (`pointer-events: none`, supaya klik tembus ke game) dan tiap panel menyalakannya sendiri; panel Cup belum, jadi semua klik jatuh ke kanvas. Tes sebelumnya memakai `.click()` lewat script sehingga tidak ketahuan; sekarang diuji dengan klik mouse sungguhan (setup, Make the draw, Play). Ikut diperbaiki: kartu setup tidak lagi "berkedip" (animasi masuk diputar ulang tiap klik karena kartunya ikut dirender ulang), dan bagan bisa di-scroll dengan roda mouse/jari selama match lain berjalan (dulu seluruh bagan digambar ulang tiap 0,15 detik dan scroll halus terputus; sekarang hanya kartu match live yang diperbarui, versi online juga) |
| 2026-12-03 | **C3 – Cup online selesai.** Room online punya pilihan **Match / 🏆 Cup** di kepala halaman (hanya online; cup sendirian ada di home). Di mode Cup pengaturan Points/Games berganti jadi jumlah pemain/tim (−/+), panjang match, dan level lawan; tombol jadi *Start the cup*. **Peserta dari room:** singles → setiap orang peserta sendiri, room mode Cup singles punya 4 tempat (kursi kosong tampil sebagai *Open place* dengan *Sit here*); ganda → tiap sisi room satu tim (dua teman di satu sisi = satu tim, kursi kosong di sisi kamu = partner AI dengan level kursi itu). Komputer mengisi sisa bagan dengan karakter yang tidak dipakai. **Server** (`src/net/runner.ts`, murni dan dites dengan jam buatan): menyimpan bagan, menjalankan beberapa match sekaligus, tiap match hanya mengirim state ke pemainnya; match AI vs AI disimulasikan di server ±6 ms per tick; match yang ada orangnya mulai otomatis **8 detik** setelah kedua peserta diketahui (hitung mundur tampil di bagan) supaya cup tidak macet; orang yang keluar/putus di match → AI melanjutkan, kalau tidak ada orang lagi match diselesaikan AI dengan kecepatan penuh; bagan terakhir disimpan di storage DO. **Browser:** saat cup berjalan room menampilkan bagan live (skor match lain bergerak), dok berisi "Your semi-final starts in 7… against …", menunggu, gugur ("You are out. The cup goes on."), atau juara + *Back to the room*. Match cup dibuka banner babak; kursi dan karakter tiap match dikirim server (di cup kursimu di match tidak selalu sama dengan kursi room). Yang join di tengah cup jadi penonton bagan ("You play in the next one"). Reload di tengah cup langsung kembali ke bagan/match. Diuji: unit test runner (singles 2 orang sampai juara, ganda dua orang satu tim dapat match yang sama di dua kursi satu sisi, match room biasa tetap jalan), dan di browser dengan 2–3 tab (ganda satu tim sampai juara, singles dua peserta, reload saat hitung mundur, penonton) |
| 2026-12-03 | **C2 – Cup offline selesai.** Kartu **Cup** di home (lebar, di bawah Singles/Doubles; menampilkan "Your cup is waiting: quarter-final" kalau ada cup tersimpan). **Setup:** Singles/Doubles, jumlah pemain dengan tombol −/+ (singles 2–16, ganda 2–12 tim karena tiap tim butuh 2 karakter berbeda dari 27 karakter yang ada), catatan ukuran bagan & jumlah bye, panjang match (1 game ke 11 / 1 game ke 21 / best of 3 ke 21), lawan (Mixed: sepertiga Hard, sepertiga Normal, sisanya Easy; atau semua satu level). Kamu jadi satu peserta (di ganda dengan partner AI); peserta AI memakai karakter yang tidak dipakai orang lain. **Bagan:** pohon gugur dengan kolom per babak + kolom Champion (trofi). Kartu match berisi nomor unggulan, potret, nama, label level, dan skor per game; yang kalah dibuat pudar; match kamu yang berikutnya menyala kuning; di laptop babak berdampingan, di HP satu babak selebar layar dan digeser ke samping. **Match lain** disimulasikan dengan simulasi game yang sama, dicicil ±6 ms per frame (tetap 60 FPS), dengan skor live di bagan; tombol *Skip to results* menyelesaikannya sekaligus. Match kamu bisa dimainkan kapan pun siap (lapangan lain menunggu saat kamu bermain). **Match cup** dibuka banner nama babak ("QUARTER-FINAL · against Pip"); hasilnya masuk bagan; kartu hasil punya satu tombol *Back to the draw* (Enter). Keluar di tengah match kembali ke bagan tanpa hasil (match bisa diulang). **Gugur:** babak tempat kamu kalah tetap selesai, lalu cup berhenti dengan pilihan *Watch it to the end* atau *New cup*. **Juara:** trofi dengan potret juara, sorakan penonton; menang final juga memicu selebrasi match biasa. Cup tersimpan di browser (lanjut setelah reload); *Leave cup* (dengan konfirmasi) menghapusnya. Diuji di browser: 3 pemain (unggulan 1 bye ke final, semifinal → final → juara), 16 pemain (7 match lain babak 16 besar selesai live ±3 detik pada 60 FPS), simpan & lanjut setelah reload, tampilan laptop dan HP. Alur gugur → nonton sampai akhir dites lewat unit test (browser sedang tersembunyi saat pengujian) |
| 2026-12-03 | **C1 – Model cup selesai** (`src/game/cup.ts`, 11 test). Peserta 2–16 dalam satu daftar (orang atau AI, singles 1 karakter, ganda 2 karakter). Bagan = pangkat dua berikutnya (2/4/8/16), slot kosong = bye. **Unggulan:** 2 untuk bagan ≤ 8, seperempat garis untuk bagan 16 (4 unggulan), diurutkan dari kekuatan (AI Hard > Normal > Easy, orang dihitung Normal kecuali diatur; seri diundi). **Penempatan** mengikuti pola BWF/ITF: unggulan 1 garis teratas, 2 garis terbawah, 3–4 diundi ke tepi luar perempat lain (bagan 16: garis 5 dan 12), 5–8 ke tepi dalam perdelapan lain (garis 4, 8, 9, 13), jadi 1 dan 2 hanya bisa bertemu di final dan 1–4 tidak sebelum semifinal (dites). **Bye** diberikan berurutan ke unggulan lalu ke peserta tak-unggulan terkuat, menyebar di bagan, tidak pernah bye vs bye. Nama babak dihitung mundur dari Final (Semi-final, Quarter-final, Round of 16). Hasil hanya diterima dari salah satu dari dua peserta match yang belum selesai. **Match AI vs AI** dimainkan dengan simulasi game yang sama tanpa render (Hard menang atas Easy ≥ 5 dari 6); simulasi maju satu babak sekali jalan dan berhenti di match yang ada orangnya, atau sampai juara kalau kamu sudah gugur. Bagan berupa JSON biasa, jadi bisa disimpan di browser atau dikirim server |
| 2026-12-02 | **Papan skor pakai avatar (masukan user):** nama "You"/"CPU" di papan skor atas diganti potret karakter tiap sisi. Ganda menampilkan dua wajah bertumpuk, wajahmu bercincin kuning dan di depan, dan tim kamu selalu di kiri (online juga untuk tim seberang). Level CPU tampil sebagai label kecil di bawah wajah lawan dan disembunyikan kalau lawannya orang. Nama lengkap ada di tooltip/aria-label. **Perbaikan server:** kunjungan biasa (bukan WebSocket) ke `/ws/KODE` dijawab 400 langsung oleh Worker; dulu diteruskan ke room yang menjawab 426, dan edge Cloudflare mengubahnya jadi error 500 (1101) |
| 2026-12-01 | **D5 – uji bersama & polish (lokal).** Diuji dengan 2–3 tab, simulasi ping (`?lag=200`, ±200 ms dengan jitter) dan bot yang benar-benar memukul: semua pukulan sendiri yang diprediksi browser cocok dengan server di tick yang sama; input terlambat hampir nol (1 di awal match); koreksi besar hanya muncul saat AI memukul (browser tidak bisa menebak kapan AI menekan tombol) dan dihaluskan. Di ganda, AI partner kadang lebih dulu memukul kok yang sama: itu keputusan server, bukan bug. Diuji juga: tab teman ditutup di tengah match → kursi menunggu 10 detik lalu AI main (bergerak ±15 m dalam 10 detik), reload langsung kembali ke room/match, room tetap ada saat server dev restart, tampilan HP portrait/landscape. **Perbaikan dari uji:** (1) pemain yang giliran servis tapi diam (AFK / tab di belakang) membuat match macet untuk semua → online servis otomatis (high) setelah **8 detik**, dengan hitung mundur 3 detik terakhir di petunjuk servis; ini bagian simulasi, jadi server dan browser tetap sama; (2) pukulan/miss sendiri yang tidak diprediksi browser tapi terjadi di server sekarang tetap tampil (dulu dibuang); (3) server restart di tengah match → browser kembali ke room, tidak terjebak di match lama; (4) label lawan di skor jadi "Rivals" (nama lengkap di tooltip; dulu "Edward & Bruno" terlalu panjang di HP) dan diperbarui saat orang keluar; (5) tab di background tidak menumpuk suara pukulan. **Teks lingkaran timing (masukan user):** lingkaran tidak lagi menyuruh tombol tertentu (F dan Space sama-sama mengenai di titik itu); tanpa teks, kecuali **"Smash!"** saat kok cukup tinggi untuk smash. Kartu tutorial disesuaikan. Belum: uji di HP asli dan di deploy Cloudflare |
| 2026-12-01 | **Lingkaran timing di semua match (masukan user):** lingkaran dari tutorial (menutup ke titik pukul, warna = kualitas, menampilkan tombol yang cocok) sekarang juga aktif saat main biasa: practice, match offline, dan online. Online tiap pemain melihat lingkarannya sendiri untuk pemainnya sendiri, termasuk tim seberang (posisinya ikut diputar 180°). Bisa dimatikan lewat switch **Timing ring** di hamburger menu (default menyala, disimpan di browser). Tidak tampil saat pause, di demo, atau setelah match selesai; tutorial tetap selalu menampilkannya |
| 2026-12-01 | **D4 – Room online selesai.** Singles/Doubles langsung membuka room di server (Cloudflare Worker + satu Durable Object per kode). Teman join lewat kode di home atau link undangan (tombol *Copy invite link*); join memberi kursi bebas di tim yang lebih sedikit orangnya, *Sit here* pindah ke kursi AI mana pun, dan karakter yang dipakai orang lain tidak bisa dipilih. Pesan untuk kasus salah: room tidak ada ("There is no room XXXX right now…"), room penuh, server tak terjangkau, koneksi hilang, room dibuka di tab lain. Kalau server tidak bisa dihubungi, room tetap jalan offline di browser (seperti sebelumnya). **Match:** dengan ≥ 2 orang di room, Start memulai match di server untuk semua; sendirian, match tetap dijalankan di browser tanpa lag. Tiap pemain melihat dari belakang timnya sendiri (tim seberang: tampilan diputar 180°, kontrol tetap sesuai layar, skor/banner/hasil dari sudut pandangnya). Online tidak ada pause, restart, slow motion atau hit-stop (waktu ikut server); *Leave match* menyerahkan kursimu ke AI sampai match selesai dan kamu menunggu di room; *Play again* kembali ke room. Orang yang join saat match berjalan menunggu di room ("A match is on"). Putus koneksi: kursi ditunggu 10 detik (reconnect otomatis, reload langsung kembali ke match), setelah itu AI mengambil alih. Ping tampil di meter FPS. Diuji: unit test snapshot/replay/host/prediksi (78 test), smoke test server (create, join, missing, taken, full, start, servis jatuh di tick yang dikirim, reconnect), dan dua–tiga tab di browser (lobby, match dua tim, kontrol tim seberang, hasil, keluar match, reload di tengah match) |
| 2026-12-01 | **Join room di home (masukan user):** panel home punya kolom kode room 4 huruf + tombol Join. Input otomatis huruf besar dan hanya menerima huruf/angka yang dipakai kode (tanpa O/0, I/1/L); Join aktif setelah 4 karakter, Enter juga bisa. Link undangan `?room=KODE` mengisi kolom itu otomatis. Kode room sendiri membuka room kamu; kode room orang lain untuk sementara menampilkan catatan bahwa join lewat kode aktif bersama mode online (D4), karena belum ada server. Kasus salah (diuji): kotak kosong atau < 4 karakter + Join/Enter → "Room codes have 4 characters"; huruf/angka mirip (O, 0, I, 1, L) dibuang dengan pesan yang menyebut karakter itu; paste link undangan utuh mengambil kodenya; teks lebih panjang dipotong ke 4; link `?room=` yang bukan kode utuh (kosong, `OO1`, `<script>`) → "That invite link has no valid room code" (aturan ketat, tidak "dibersihkan" jadi kode lain). **Room yang tidak ada** baru bisa dideteksi setelah ada server (D4): server akan menjawab tidak ditemukan dan pesannya ditampilkan di tempat yang sama |
| 2026-12-01 | **Room jadi halaman lobby (masukan user, bukan popup lagi):** saat room terbuka, match latar berhenti dan **karakter pilihan tiap kursi berdiri di lapangan menghadap kamera**: tim kamu besar di depan (lingkaran kuning di kakimu), lawan di seberang net, dengan kamera lobby yang bergoyang pelan. Ganti karakter langsung mengganti model 3D-nya, dan karakter barumu mengangkat raket. Halaman: bar atas (Home, judul, Singles/Doubles, kode room), panel kiri tim kamu + nama, panel kanan lawan (level AI) + Points/Games, dok bawah berisi strip karakter dua baris yang bisa di-scroll ke samping + tombol Start besar. HP portrait: lineup di atas, lembar bawah berisi karakter → Start → tim → lawan; HP landscape: tim di kiri, kru di kanan, lapangan di tengah. Meter FPS tetap terlihat di laptop (panel lawan turun di bawahnya); petunjuk tombol di pojok disembunyikan di room |
| 2026-12-01 | **Halaman home (masukan user):** menu utama jadi layar home sungguhan. Di belakangnya **match ganda AI-vs-AI berjalan langsung** ("attract mode") dengan kamera yang bergerak pelan mengitari lapangan, tanpa blur; hanya ada gradasi hangat di belakang panel. Panel berisi logo besar, kartu Singles/Doubles, Practice, How to play, dan chip profil (potret + nama, klik untuk mengganti di room). Di laptop panel ada di kiri dan lapangan dibingkai di kanannya; di HP portrait panel ada di bawah (zona jempol) dan kamera menunduk supaya lapangan tampil di atasnya; di landscape panelnya ringkas di kiri. Skor dan call-out match tidak tampil di home |
| 2026-12-01 | **Perbaikan:** (1) meter FPS sebelumnya tertutup blur menu (z-index di bawah overlay) sehingga tampak terpotong; sekarang selalu di atas, dan di HP disembunyikan selama kartu room/hasil terbuka. (2) Karakter kembar (Ace, Max, Rafa) muncul karena look Classic hanya punya 4 skin asli. Pilihan look (Classic/Sporty/Chibi) dihapus atas permintaan user: **semua karakter jadi satu daftar di satu halaman**, masing-masing tampil unik: 10 kit sporty chibi, 4 Kenney asli (Jay, Skye, Rook, Nova), dan 13 kru Chef Intern |
| 2026-12-01 | **D3 – Karakter Chef Intern:** 4 badan KayKit Adventurers (Knight, Barbarian, Mage, Rogue; CC0) plus kepala/ekor hewan dari Chef Intern (Pip, Ginger, Bruno, Hopper, Waddles, Rusty, Truffle, Peanut) dan Icy (mahkota + rok; Draco, decoder di `public/draco`), disalin ke `public/assets/characters/kaykit/`. Kit badminton: badan jadi jersey warna khas tiap karakter, kaki jadi celana pendek + kaus kaki, lengan jadi bulu/sarung tangan (hewan, Icy) atau lengan asli (manusia), headband tipis di dahi untuk manusia (hewan tanpa headband, Icy tetap bermahkota). `Rig` sekarang membangun kedua keluarga dan memetakan nama tulang kanonik (Kenney) ke tulang KayKit (`upperarmr`, `lowerarmr`, `wristr`, `spine`, `head`…), jadi ayunan raket, lompat smash, dan selebrasi memakai kode yang sama. KayKit tidak punya klip lompat: smash = pose idle yang diangkat kode. Kru dimuat di latar setelah layar pertama (±2,7 MB); sebelum selesai, karakter itu sementara tampil sebagai Ace. Kursi AI di room memakai kru Chef Intern dulu (Ginger, Knight, Bruno). Pemilih karakter menampilkan 27 karakter; di landscape grid-nya bisa di-scroll sendiri |
| 2026-12-01 | **D2 – Alur menu & room:** menu utama sekarang cuma **Singles** / **Doubles** (kartu besar) dan **Practice**. Singles/Doubles membuka **room**: kode 4 huruf (alfabet tanpa huruf mirip, aktif untuk teman di D4), switch Singles/Doubles, kursi tim kamu dan lawan (kursi AI dengan chip level Easy/Normal/Hard per kursi), Points/Games/Look, nama (maks. 12 karakter), dan pilih karakter dari potret. Start (atau Enter) → tutorial kalau belum pernah → match; selesai/keluar match kembali ke room yang sama (tombol hasil jadi "Back to room", menu hamburger "Leave match"); Esc di room → menu. Logika room murni di `src/game/room.ts` (dites, nanti dipakai server): kursi near0/near1/far0/far1, AI dapat karakter yang belum dipakai dan bernama sesuai karakternya, karakter yang kamu pilih dilepas dari AI. Game menerima level per kursi (`seatLevels`) |
| 2026-12-01 | **Karakter yang bisa dipilih (sementara, sebelum D3):** 10 orang dari model Kenney (`people` di `shared/characters.json`): Ace, Mira, Theo, Lena, Max, Ivy, Kofi, Sora, Rafa, Nia, masing-masing dengan kit sporty + warna topi, dan skin Kenney asli untuk look Classic. Potret kepala-bahu dibuat sekali per look dengan renderer kecil terpisah (`src/render/portraits.ts`). Pilihan, nama, format, level, poin dan look tersimpan di `rooftop-badminton:menu`. Tata letak room: HP portrait bertumpuk (tim atas-bawah, Start menempel di bawah), landscape dua kolom tanpa scroll, menjauhi tombol hamburger |
| 2026-12-01 | **D1 – Ganda 2v2 melawan AI:** menu punya pilihan **Singles / Doubles 2v2**. `Rally` sekarang berisi tim 1–2 pemain (`teams`, `swing(side, slot)`, event membawa `slot`); satu tim tetap tidak boleh memukul dua kali berturut-turut. Aturan servis ganda BWF di `Match` (`rightCourt`, `serverSlot`, `receiverSlot`): server pindah kotak tiap timnya menang poin saat servis, penerima diagonal, tim yang merebut servis tidak pindah posisi, tiap game mulai dengan slot 0 di kanan. Kotak servis ganda: lebar ganda, berhenti di garis servis panjang ganda (0,76 m dari belakang); servis tinggi AI diarahkan sebelum garis itu, pukulan arah sampai garis samping ganda |
| 2026-12-01 | **AI tim:** yang mengambil kok adalah pemain yang raketnya paling dekat dengan titik jatuh (keduanya menghitung dari data yang sama, jadi tidak rebutan). Partner AI kamu baru mengambil kalau dia ≥ 0,6 m lebih dekat (`HUMAN_BIAS`), jadi kok dalam jangkauanmu tetap milikmu. Partner main satu level di atas lawan Easy. Formasi: depan-belakang saat tim menyerang (setelah smash/drop/net atau saat lawan mengangkat bola), sejajar kiri-kanan saat bertahan. Simulasi 6 match: rally rata-rata ±6,6 pukulan (singles ±5,2), tanpa fault servis, kedua partner sama-sama memukul; tim kamu menang ±65% poin melawan Easy, ±45% Normal, ±34% Hard (diuji di `doubles.test.ts`) |
| 2026-12-01 | **Tampilan ganda:** partner memakai kit tim yang sama dengan warna topi beda (teal untuk partnermu, kuning untuk lawan); di gaya Classic partner adalah dua karakter Kenney lain. Lingkaran kuning di kaki kamu. Callout PERFECT/SMASH, statistik akhir, dan getar hanya untuk pukulanmu sendiri. Slow-mo memperhitungkan seluruh tim penerima |
| 2026-12-01 | **U4 – Tutorial rally pertama:** jalan otomatis saat pertama kali menekan Play atau Practice, sebagai rally latihan dengan partner latihan; setelah selesai lanjut ke yang dipilih. Lima langkah: Move (bergerak ±0,8 detik) → Serve → Hit it back (2 kali mengembalikan) → Go for PERFECT (satu PERFECT, atau lanjut setelah 5 pukulan) → Smash and drop (satu smash/drop/net shot, atau setelah 5 pukulan) → "You're ready!" dengan tombol Play the match / Keep practising. Kartu di atas lapangan (teks keyboard atau tombol sentuh), tombol Skip, catatan singkat saat meleset atau kok lolos. Tersimpan sekali di `rooftop-badminton:tutorial-done`; **How to play** di menu hamburger mengulanginya. Logika murni di `src/game/tutorial.ts` (dites) |
| 2026-12-01 | **Cincin timing (selama tutorial):** `Rally.timingGuide()` mensimulasikan kok ke depan dan mencari kapan tekan tombol memberi kontak terbaik dari posisi pemain sekarang, plus tombol yang paling cocok (Smash/Drop). Cincin luar mengecil ke cincin dalam di titik kontak selama 0,6 detik terakhir dan menyala saat waktunya; label menunjukkan tombolnya. Hijau = posisi pas untuk PERFECT, kuning = good, oranye = baru terjangkau. Tidak muncul kalau kok di luar jangkauan (ikuti penanda jatuhnya kok). Dites: mengikuti cincin menghasilkan PERFECT |
| 2026-11-29 | **Meter FPS (masukan user):** di bawah tombol hamburger: FPS, rata-rata ms per frame, frame terlama dalam ½ detik terakhir, dan resolusi yang sedang dipakai (mis. `1.5×`). Hijau ≥ 55 fps, kuning ≥ 40, merah di bawahnya. Bisa dimatikan lewat switch **Show FPS** di menu hamburger (default menyala) |
| 2026-11-29 | **U2 – Resolusi adaptif:** `src/render/adaptive.ts`. Diukur per jendela 2 detik: rata-rata > 20 ms (< ±50 fps) → resolusi turun satu tingkat; ≥ 10 detik lancar (< 17,5 ms) → naik satu tingkat. Kalau langsung lambat lagi setelah naik, tunggu berikutnya dua kali lipat (tidak kedip-kedip). Tingkat High: 1,5 → 1,25 → 1 → 0,85 (dibatasi DPR layar); Low: 1 → 0,85 → 0,7. Frame > 250 ms (pindah tab) diabaikan. `?noadapt` mengunci resolusi untuk pengukuran. Diuji dengan frame lambat buatan: 1,5× turun ke 0,85× dalam ±6 detik, naik lagi ±10 detik setelah lancar |
| 2026-11-29 | **U3 – Pengalaman HP:** menu hamburger dapat **Fullscreen** (Fullscreen API; tidak tampil di iPhone karena Safari iPhone tidak mendukungnya), **Install as app** (prompt install Chrome/Android saat ditawarkan), dan di iPhone tips "Share → Add to Home Screen". Manifest PWA (`display: fullscreen`, orientasi bebas, ikon 192/512 + maskable dari `assets-src/icon/icon.svg`) dan meta Apple. Tanpa service worker (supaya update selalu langsung terlihat). Switch **Vibration** (hanya di HP yang bisa getar, praktis Android): getar 12 ms saat memukul, 28 ms untuk smash, dua ketukan untuk PERFECT. Di landscape menu hamburger jadi dua kolom (setting kiri, aksi kanan). Belum diuji di HP asli |
| 2026-11-29 | **Menu hamburger & landscape (masukan user, ala Chef Intern):** tombol zoom, speaker dan pause digabung ke satu menu hamburger di kanan atas: Sound, Music, High graphics (switch), Zoom (− / slider / +), dan saat main: Resume, Restart match, Quit to main menu. Membuka menu = pause; `Esc` membuka/menutup. Sound/Music/Graphics pindah dari menu utama ke sini (tersimpan di `rooftop-badminton:settings`). Joystick selalu terlihat di pojok kiri bawah. Layar pendek (HP landscape, tinggi ≤ 500 px): skor, banner, tombol sentuh lebih ringkas, menu utama dua kolom, panel hamburger muat tanpa scroll, kamera sedikit lebih rapat di layar sangat lebar |
| 2026-11-29 | **Audit performa:** di laptop retina 1440×900 mode High (pixel ratio 2 = 5,2 juta pixel/frame) hanya ±51 fps dengan frame 33 ms; bottleneck-nya fill-rate, bukan jumlah objek (mematikan bayangan penonton tidak berpengaruh). Pixel ratio High dibatasi 1,5 → stabil 60 fps. Satu frame: ±190 draw call, ±147 ribu segitiga, 15 mesh skinned. Perbaikan bocor: tiap ganti gaya karakter ±15 tekstur tulang (bone texture) tidak dibuang; sekarang `skeleton.dispose()`. Tab disembunyikan / HP dikunci → match pause dan audio di-suspend |
| 2026-11-29 | **Polish (M6):** kontrol sentuh: joystick muncul di titik jari menyentuh (separuh kiri), lari kalau didorong >85%, tombol SMASH/DROP, pause; petunjuk keyboard disembunyikan di layar sentuh. Setting Graphics: High (pixel ratio s/d 2, shadow 2048 px, bloom, SMAA) atau Low (pixel ratio 1, shadow 1024 px, tanpa bloom/SMAA), default Low di perangkat sentuh. Layar hasil menampilkan rally terpanjang, PERFECT, smash dan winner. Progres loading dalam persen, favicon kok, meta deskripsi |
| 2026-11-29 | **Audio (M5):** semua suara disintesis dengan Web Audio (`src/audio/`), jadi tidak ada file audio, unduhan, atau lisensi. Tiga jalur: efek, suasana, musik, lalu limiter. Audio baru jalan setelah klik/tombol pertama (aturan browser). Pengaturan Sound/Music di menu, tombol speaker di samping zoom, dan tombol `M`. Bisa diganti rekaman CC0 nanti kalau perlu |
| 2026-11-29 | Musik: loop lo-fi 78 BPM, empat bar (Fmaj9 – Em7 – Dm9 – Cmaj7), electric piano, bass, drum swing, desis vinyl. Suasana: dengung lalu lintas, angin, burung sesekali, klakson jauh |
| 2026-11-29 | Juice: hit-stop 50–90 ms dan guncangan kamera saat smash (lebih kuat kalau PERFECT). Slow-mo ×0.4 di game/match point pada setengah detik terakhir kok yang akan mengakhiri rally (keluar, atau jatuh jauh dari jangkauan penerima). Bulu kok saat dipukul keras, debu saat kok jatuh, confetti saat menang match |
| 2026-11-28 | **Gaya karakter untuk A/B testing (masukan user):** menu punya pilihan **Classic** (skin Kenney asli, tanpa topi, seperti sebelum M4), **Sporty** (baju sporty + topi) dan **Chibi** (baju sporty + topi, proporsi chibi). Disimpan di browser; `?style=classic|sporty|chibi` untuk link perbandingan. Bisa diganti di tengah match, karakter dibangun ulang langsung. Default saat ini Chibi |
| 2026-11-28 | Chibi dibuat dengan skala tulang di atas animasi (kepala ×1.62, punggung ×0.88, lengan ×0.86, kaki ×0.72) dan model diturunkan sebanyak kaki yang hilang, jadi rig dan semua animasi tetap sama |
| 2026-11-28 | Topi dibuat ulang karena terlalu besar ("topi petani"): ukurannya diambil dari bentuk kepala yang sebenarnya, kubah menutupi 40% atas kepala, lidah pendek. Rambut di bawah topi ditarik masuk ke kubah (salinan geometri khusus karakter bertopi), jadi topi bisa kecil tanpa rambut menembus |
| 2026-11-28 | Perbaikan: tinggi lompat smash dan lompatan selebrasi sebelumnya ikut dibagi skala model (lompat ±1.1 m); sekarang 0.45 m dan 0.28 m sesuai rencana |
| 2026-11-28 | **Zoom (masukan user):** di laptop kamera dibuat lebih lebar secara default (FOV 54°) supaya langit dan kota terlihat seperti di tampilan HP; tampilan potret tidak berubah. Ditambah zoom ala Chef Intern: tombol − / +, scroll, pinch, tombol `-` / `=`, disimpan di `localStorage`. Di layar sempit pil Move/Run disembunyikan supaya petunjuk servis tidak menimpa pil tombol |
| 2026-11-28 | **Kontrol & bahasa (masukan user):** pukulan keras pindah ke `F` (Smash) dan pukulan halus ke `Space` (Drop) supaya dekat dengan WASD; `J`/`K` dan `Z`/`X` tetap jadi alternatif. Semua teks UI jadi bahasa Inggris (istilah "keras/halus" diganti Smash/Drop), dikumpulkan di `src/ui/strings.ts` |
| 2026-11-28 | **Revisi M3 (masukan user):** (1) kota dibangun dari tipe gedung bervariasi: blok dengan cornice, setback bertingkat, kubah dengan drum dan finial, menara art-deco berpuncak runcing, menara jam beratap limas, plus tandon, rumah tangga dan antena di atap. Landmark diletakkan di dalam pandangan kamera. (2) Jendela kota kecil dan redup tanpa glow: ±11% menyala dengan emissive 0.35, di bawah ambang bloom. (3) Lampu gantung hanya mengikuti pagar kiri, belakang dan kanan, tidak melintang di atas lapangan. (4) Senja: matahari rendah (±14°) dari belakang-kanan berwarna oranye, cahaya langit keunguan untuk kontras hangat-dingin, langit gradasi amber → peach → ungu dengan awan dan glow matahari, kabut oranye, grading dengan bayangan keunguan + highlight amber + kurva S |
| 2026-11-28 | Kamera siaran sedikit didongakkan (FOV 42°, tepi atas ±7° di atas cakrawala) supaya ada pita langit di atas skyline. Tinggi gedung dibatasi `6 + 0.055 × jarak` supaya langit tetap terlihat; hanya landmark yang boleh menjulang |
| 2026-11-28 | **AI (M2):** satu kelas `Ai` untuk semua level, termasuk partner latihan (menggantikan `feeder.ts`). AI membaca lintasan dari simulasi yang sama, memilih pukulan, berlari, dan menekan tombol sebelum kontak seperti manusia. Level hanya beda di batas "manusiawi": waktu reaksi, kecepatan lari, error timing, salah posisi, dan seberapa sering smash/net/drop/mengarah ke garis. Hasil simulasi lawan AI Normal: Mudah menang ±19% poin, Normal ±44%, Sulit ±66% |
