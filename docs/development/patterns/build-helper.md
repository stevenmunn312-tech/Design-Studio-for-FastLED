# Build helper

The local FastAPI helper in `backend/` (`app.py` wires up `toolchain.py`, `firmware.py`,
`streaming.py`, `radio.py`, `sd_card.py` and `storage.py`): build timing, binary export, project
saves, and keeping both toolchains' caches warm. Engine-specific accommodations are in the
[fbuild workaround record](../../runbooks/fbuild-workarounds.md); endpoints are in the
[API reference](../../reference/api/upload-helper.md).

## Builds and engines

- **One build at a time, either engine.** fbuild builds and arduino-cli compiles both take the token
  lock through `_wait_for_build_lock` (`firmware.py`), which narrates `[waiting]` and returns `busy`
  after `_FBUILD_LOCK_TIMEOUT_S`. fbuild needs it for its one project directory; arduino-cli because
  every sketch shares its core cache and library folder, and overlapping compiles there give
  `ld: file truncated`. An arduino-cli upload releases the lock after compiling, so a capacity check
  can compile while the board flashes. Cancel reaches a build still queued: `_wait_for_build_lock`
  stops on its run's cancel flag (`_cancel_active_build` wakes the lock) and the run reports
  `*** CANCELLED ***`, never `busy`.
- **Reclaim needs the holder gone.** `_FbuildBuildLock` records the holder's `_BuildRun`. A run
  executing inside `next()` is never reclaimed, however quiet. Only a run suspended at a `yield` with
  its stream unread for `_FBUILD_LOCK_STALE_S`, or a finished one, is abandoned; reclaiming cancels it
  and stops its process. Library downloads `touch()` the lock per chunk.
- **A browser that leaves stops nothing mid-write.** `_BuildStreamingResponse` (`firmware.py`)
  reads the rest of an abandoned build or flash stream on a thread, marked with
  `toolchain._build_was_abandoned`: the running compile or flash finishes (a killed flash breaks the
  app), no further tool starts, a queued build leaves the queue, and the lock and counters are
  released. Cancel still stops it. An SD transfer is closed at once. No library download or fbuild
  retry starts, and a phase refused for abandonment leaves fbuild's daemon running.
- **A killed arduino-cli compile is swept** (`compile_marker.py`, decided 2026-12-28). A forced kill
  can leave a truncated object newer than its source, which every later build reuses
  (`ld: file truncated`). `_marked_compile` writes a marker to `<data dir>/.interrupted-compiles/`
  before each compile and removes it when the compiler exits by itself. A marker left behind makes
  `sweep` delete every file modified since that compile started in its build folder
  (`<cache>/sketches/<MD5 of the sketch path>`, all of `sketches/` if that is absent) and in
  `<cache>/cores`. `<cache>` is whichever exists of `ARDUINO_BUILD_CACHE_PATH`, `config dump`'s
  `build_cache.path`, `<user cache>/arduino` and `<temp>/arduino`; the location is read, never moved,
  so warm caches stay warm. It runs after Cancel, the exit hook and a reclaimed lock, before the next
  compile, and at helper start.
  - `build.options.json` is kept while it parses: without it arduino-cli would not wipe the folder
    for another board. A build folder with no readable one is deleted whole.
  - A running compile locks its marker, and nothing is swept while any marker is locked. A file that
    will not delete is listed in the marker and retried while its mtime is unchanged.
  - Sketch sources and fbuild's tree are never swept, so the mtime rules under Caches and writes
    are unaffected. A new arduino-cli compile path must go through `_marked_compile`.
- **A queued build stops an abandoned compile for something else** (`_stop_abandoned_compile`).
  A streamed build behind an abandoned arduino-cli compile kills and sweeps it, unless both are for
  the same sketch folder and board, when finishing it is quicker. A flash is never stopped, a
  capacity check stops nothing, and nothing is stopped when `config dump` did not answer. An fbuild
  compile is waited for: nothing establishes that its cache survives a kill. A wait says why
  (`[waiting] an earlier build ...`) and does not count towards `_FBUILD_LOCK_TIMEOUT_S`: a streamed
  build allows `_ABANDONED_BUILD_WAIT_S` (30 min) before `busy`. Capacity checks keep the short limit
  and are retried by the frontend.
- **Cancel covers the SD transfer and the whole process tree.** `_serial_send` is a build run of its
  own with an `on_cancel` that interrupts the serial read and write. Outside Windows each tool leads
  its own process group and Cancel signals the group; an atexit hook stops tools still running when
  the helper exits. In the browser, a Cancel the helper finds nothing to stop aborts the fetch at
  once; otherwise the fetch is aborted after `CANCEL_GRACE_MS` if the stream has not ended.
- **A build checks free space before fbuild downloads anything.** `_build_space_shortfall` wants 5 GB
  while fbuild's cache (`~/.fbuild`, or `FBUILD_CACHE_DIR`) is empty, 1 GB after, on the drives of
  the cache and `_BUILD_DIR`, and refuses with a `[disk-space]` line. `parseStatus` names that, and
  tool output for a full disk or a failed download, instead of a build error. The helper's own
  last line agrees: a run that stopped before the sketch returns phase `space` or `download` (an
  Arduino library install, or an fbuild tool download that kept breaking off), and
  `_upload_result_lines` says the sketch was not compiled instead of "didn't compile" (decided
  2026-12-08).
- **A core install checks free space too.** `/api/core/install` and each core of
  `/api/core/upgrade` call `_core_install_space_shortfall` before anything is downloaded or
  registered; it measures the drive of arduino-cli's data folder (`config dump`'s `directories.data`)
  against `_CORE_INSTALL_FREE_BYTES` (9 GB for the ESP32 core: 2.0 GB of archives, which arduino-cli
  keeps, and 6.3 GB unpacked). The same `[disk-space]` line ends the stream, and `uploadStore`'s
  `installCore` and `upgradeCores` name it instead of "Core install failed" or "Update complete". A
  pinned-core bump should re-measure its entry.
- **Closing the desktop window over a run asks first.** `toolchain.user_run_active` (any
  non-background `_BuildRun`) gates the WebView2 window's `closing` event, because WebView2 does not
  run the page's `beforeunload`; the page's own `beforeunload` (`watchHelper`) covers the Chromium
  app window and browsers while `uploadStore` has an active run.
- **Vendored archives are hash-pinned.** `_PINNED_ARCHIVE_SHA256` is checked after download and
  before extraction; a mismatch installs nothing. Every entry is pinned (a test requires it), so a
  version bump records the new tag's digest; an entry of None would install and log `[unverified]`
  with the digest to record.
- **Cancelling fbuild stops its daemon too.** Cancel kills the `fbuild` client, but a daemon started
  by an earlier build is not its child. `_compile_upload_fbuild` calls `_stop_fbuild_daemon` (a tree
  kill of the PID `fbuild daemon status` names) before it releases the lock, whenever a phase ended
  cancelled or the stream dropped mid-phase.
- **Engine choice per build.** `_engine_for_board` moves a build off fbuild when fbuild has no
  environment for the board (`_PIO_BOARDS`) and for the Bluetooth Music Player, which builds with
  arduino-cli only. fbuild refuses these only when arduino-cli is not installed.
- **Retry reuses a compiled build.** The IR learn Retry sends `reuseCompiled` after the helper
  reports `[compiled] firmware ready`. `_compiled_uploads` tracks the source and board settings for
  each Arduino sketch directory and the shared fbuild workspace; every fresh compile invalidates that
  workspace first and records it only after compile and size checks pass. A retry with no matching
  successful build reports an error instead of compiling or flashing another program. Changing the
  serial port is allowed. Compile failures still recompile.
- **Physical ESP32 module facts reach both engines.** The Board node's `flashMb` is not encoded by a
  generic FQBN such as `esp32:esp32:esp32s3`. `_arduino_fqbn` resolves declared `_PIO_BOARDS`
  variants into Arduino menu options (`FlashSize`, `PartitionScheme`, `CDCOnBoot`) while fbuild
  resolves them into a generated environment. Keep capacity checks, uploads, binary exports and
  SD-player flashes on that one path: an N16R8 with `PSRAM=opi` must compile as 16 MB flash with the
  3 MB application partition, not Arduino's 1.31 MB dual-OTA slot. Never infer a larger chip from a
  generic family name.
- **A sketch that takes wireless updates chooses its own flash layout.** `_takes_wireless_updates`
  reads the sketch's marker, so capacity checks, uploads, exports and players agree with no request
  field ([design](../../design/wireless-updates.md)). fbuild uses the board's `_ota` environment and
  Arduino CLI a two-program `PartitionScheme` in place of `huge_app`. A board whose menu has no
  `min_spiffs` names its own in `arduino_ota_scheme`.
- **fbuild never writes `otadata`** (checked at 2.5.61), the record of which program slot an ESP32
  starts. `_select_first_slot` resets it before a USB upload of a two-slot build; without that, a
  board once updated over the network keeps starting its old program.
- **Read fbuild's output through `_fbuild_output_dir(env)`**, never a path built by hand. With Windows
  long paths off (the default) fbuild moves the output of a project whose build path is 64 characters
  or longer to `C:\fbuild-cache`, and the installed app's path is. The helper takes the folder from
  the build's own `Artifact:` line. Export Binary once read the project folder and handed out an
  older image, or none.
- **Pin numbering is chosen in the FQBN.** The Arduino Nano ESP32 (`esp32:esp32:nano_nora`) defaults
  to D and A numbers, and every generated sketch writes GPIO numbers, so its `_PIO_BOARDS` entry sets
  `PinNumbers=byGPIONumber` through `arduino_options` (and `-DBOARD_USES_HW_GPIO_NUMBERS` for
  fbuild). It also sets `PartitionScheme=default`, because `_arduino_fqbn` otherwise adds `huge_app`,
  which that board's menu lacks.
- **Arduino CLI links a core's bundled library only when a sketch file includes it.** The Adafruit
  nRF52 core and Seeed's fork define `Serial` in Adafruit TinyUSB, and FastLED reaches `Serial` from
  every sketch, so `_sync_serial_library_source` writes `fls_core_serial.cpp` beside the sketch for
  those FQBNs and removes it for any other (a sketch folder is reused when the board changes). The
  generated sketch stays the same for every board. fbuild links the library unasked.
- **The arduino-cli engine has its own sketchbook.** `toolchain.py` sets
  `ARDUINO_DIRECTORIES_USER` to `<build dir>/.arduino-sketchbook` at import, unless the user set it.
  Every library install and readiness check (`config dump`) therefore reads that folder, never the
  Arduino IDE's sketchbook, so the IDE keeps its own library versions. Cores still come from the
  shared `Arduino15` data folder, because they are gigabytes and a pinned core is never downgraded.
  The variable outranks the config file; `test_arduino_sketchbook.py` holds both cases (L8,
  decided 2026-12-08).
- **IRremote readiness.** Arduino IR builds query `config dump --format json` and check the
  sketchbook's `libraries/IRremote` header and pinned version before installing. A matching checkout
  skips `lib install`. The files are rechecked each build, so removal or a version change triggers
  installation.
- **Locks that stream cleanup takes are re-entrant.** The collector can close an abandoned build,
  flash, monitor or export generator on any thread at any allocation, and that cleanup takes
  `_active_build_lock`, `_flash_lock`, `_monitor_lock` or `_active_exports_lock`. Each is an `RLock`,
  so a thread that already holds one does not wait on itself; code that reads a shared list under one
  reads a copy. A new lock taken in a generator's `finally` follows the same rule.

## Caches and writes

- **Every write to a generated sketch or reused sketch directory goes through
  `toolchain._write_if_changed(path, text)`**, never a bare `path.write_text(...)`. Both toolchains
  decide what to recompile from mtimes, so rewriting identical bytes forces a rebuild nobody asked
  for. `_write_fbuild_main` and `_sketch_workspace`'s `<name>.ino` use it.
  `backend/tests/test_scaffold_writes.py` asserts a second identical write leaves the mtime alone.
- **Sibling files.** The show sketch's one header per pattern travels as `files: {name: text}` beside
  `ino` in the upload, capacity-check and binary-export calls (`sketchBody` in
  `src/utils/backendClient.ts` splits the marked blocks of `src/codegen/sketchBundle.ts`).
  `_sketch_files_from` accepts only plain header names (`pattern_0.h`, never a path).
  `_write_sketch_files` writes them through `_write_if_changed` and records the names in `.fls-files`
  so the next build removes the headers it no longer sends and nothing else in the folder. A build's
  reuse identity covers the `.h` files as well as the `.ino`. Pass `files` only when there are any.
- **arduino-cli keys its build cache on the sketch path**, so `_sketch_workspace(name, ino)` compiles
  from one reused directory per sketch name (`_SKETCH_DIR_ROOT`, gitignored as `backend/sketches/`)
  rather than a fresh temp directory, which would rebuild all of FastLED every time. A capacity check
  and an upload can run at once, so `_sketch_dir_lock(name)` is taken non-blocking: if another build
  holds it, `_sketch_workspace` falls back to a private temp directory removed afterward rather than
  share the directory (a binary built from the other build's source) or block. Callers use
  `_compile_upload_in_workspace(label, workspace, ino, ...)`, which takes the build lock before the
  folder, so a build queued behind another compiles in the warm folder; `_sketch_workspace` falls
  back to a private temp folder only while the previous build is still flashing from it.
- **The SD player builds in its own workspace**, `PLAYER_SKETCH` (`player`), so a player and an
  ordinary sketch never evict each other's cache. Anything that compiles the player ahead of its
  upload must use the same folder or the upload starts cold (a 6.5-minute ESP32-S3 rebuild):
  `/api/compile-check` takes `"sketch": "player"`, which `compileCheck(..., 'player')` sends for a
  player subject and the card-reader fit check.
- **Compile-fixture runners share one folder per exact FQBN**
  (`scripts/compile-fixtures/fixture_workspace.py`), whichever runner and family a fixture belongs
  to. One folder for two FQBNs, or one board with different options, wipes the cache on every switch.
  `compile-matrix.py` orders legs by engine, FQBN and library set to match.

## Timing and the log

- **Build and upload timing is computed once and shared by both engines.** `_run_phase` (the per-phase
  runner `_compile_upload` and `_compile_upload_fbuild` both call) times itself onto its
  `[label exit code: N]` line, and the `_reports_total_time` decorator ends every run with one
  `  [time] total ...` line, clocked from before the lock is acquired so queued wait counts. A
  refused or `busy` build reports no time. `uploadStore.ts`'s `parseStatus` is the one place that
  reads `[time] total` (last match wins, since a show upload can log more than one) into
  `UploadStatus.elapsed`, only on a finished `done` run.
- **`src/utils/logView.ts`'s `ALWAYS_KEEP` regex must name any new always-visible log marker** (as it
  does `\[time\]`, `\[binary\]`, `\[compiled\]`, `\[waiting\]`), or the condensed Output console view
  filters it out as noise.
- **Export Binary is the same compile an Upload runs, stopped at the image.** `/api/compile-binary`
  streams the build log as `/api/upload` does (a build is minutes long and a silent wait reads as a
  hang) and ends with `[binary] id=<id> name=<file> bytes=<n>`, which `GET /api/compile-binary/{id}`
  then serves. The marker is a three-site contract: the emitter, `backendClient.ts`'s `exportBinary`
  (which matches on a running tail, since the marker can land split across two chunks), and
  `ALWAYS_KEEP`. Returning the bytes from the same request was rejected: holding the stream back is
  the silent wait again, and base64 inside the log splits on chunk boundaries. Which image is derived,
  never assumed: `_EXPORT_PREFERENCE` prefers an ESP32 `.merged.bin` (flashes at offset 0) over the
  application image beside it (0x10000, plus a bootloader and partition table already on the board),
  then fbuild's `firmware.bin`, then `.hex` or `.uf2`; an `rp2040:` board takes the `.uf2` first. fbuild merges nothing, so for an ESP32 env
  `_fbuild_esp32_export` merges `bootloader.bin` (offset from its header's chip id), `partitions.bin`
  (0x8000), `boot_app0.bin` (otadata) and `firmware.bin` (the table's app slot) into
  `<name>.merged.bin` for 0x0, as esptool's `merge_bin` does; with a part missing or the chip unknown
  it exports `<name>.app-0x<offset>.bin` and logs the offset. arduino-cli is directed at an output directory
  (`_compile_upload`'s `output_dir`, used by nothing else); fbuild builds in place, so artifacts are
  fetched from the env id the build resolved. The button is gated on the helper being ready, where
  Export `.ino` is not.
- **Export PlatformIO repeats the helper's build tables in the browser.** It must work with no
  helper, as Export `.ino` does, so `src/codegen/platformio/` holds its own copy of `_PIO_BOARDS`,
  the library pins, `_FBUILD_ESP32_PLATFORM`, the build flags and `_LV_CONF_TEXT` with its font
  and widget rules. `helperBuildTables.test.ts` there reads `backend/toolchain.py` and
  `firmware.py` by path and fails on any difference, so a pin bump or a new board changes both
  sides in one commit; a `vitest related` run from a backend-only change does not reach it, so run
  it by name. A `_PIO_BOARDS` key the test does not know fails it on purpose: decide whether an
  exported project needs the new setting. `platformioProject` writes the one environment
  `_fbuild_env_for_fqbn` would pick (a PSRAM option wins over a flash size, a flash size counts
  only where declared, USB CDC only on a two-socket board). A project differs from the helper's
  scaffold in seven ways, each on purpose
  ([record](../../reports/compile/boards-and-links.md#platformio-export-build-checks)):
  - Libraries are `lib_deps` tag-archive URLs. PlatformIO does not check them against
    `_PINNED_ARCHIVE_SHA256`. A library that another pinned one names in `depends` is listed
    before it (`Adafruit_ZeroDMA`, then `Adafruit_ZeroI2S`), or PlatformIO fetches that
    dependency's newest release from its registry as a second copy.
  - The PSRAM bus is written as `board_build.arduino.memory_type` beside
    `board_build.memory_type`. The ESP32 core's PlatformIO script (`pioarduino-build.py`) takes
    the SDK folder from the nested key alone: an N16R8 project with only the plain key built
    against `dio_qspi` without a warning. fbuild reads only the plain key. Read a PSRAM claim
    from a verbose build's `-I.../<bus>/include` path, never from the `.ini`.
  - `lv_conf.h` sits in `include/` with `-Iinclude`. PlatformIO gives that folder to the
    project's own sources only, and LVGL compiles as a library.
  - Board ids are PlatformIO's own where fbuild's manifest spells them differently
    (`PLATFORMIO_BOARD_IDS`), and a board PlatformIO has no entry for gets no project
    (`NOT_ON_PLATFORMIO`).
  - Every platform is named at a release (`PLATFORM_RELEASES`), where the helper names it bare
    for fbuild, which pins its own cores. A platform holds the Arduino core, and a newer one
    can outrun the pinned FastLED: `ststm32` 20 ships STM32 core 3, whose `enableTimerClock`
    FastLED 3.10.10 collides with, so STM32 stays on 19.7.1 and core 2.12.0. Raise a release
    only with a build of its project, and bump FastLED with a build of every project.
  - `lib_ignore` names bundled libraries by core (`IGNORED_CORE_LIBRARIES`). PlatformIO's
    dependency finder follows an `#include` whatever `#if` surrounds it and builds the library
    that owns the header, where Arduino CLI runs the preprocessor first. On the Adafruit SAMD
    core that builds its TinyUSB library, which stops with `#error TinyUSB is not selected`,
    and its SAMD21-only `I2S` library, which FastLED names for other boards. On the Renesas
    core it builds an `I2S` library whose `r_i2s_api.h` the core does not ship. A new core
    gets its entries from a build of an exported project, not from reading.
  - `fls_core_serial.cpp` is left out. PlatformIO links the Adafruit nRF52 core's TinyUSB
    library through FastLED, which includes that core's SPI library.

  A project or board name goes through `oneLine` before it reaches `platformio.ini`: the file can
  name scripts PlatformIO runs, and a name with a line break would end its comment.
- **A run is Done only on the helper's own success line.** `backendClient.ts`'s `pipeStream`
  throws `HelperRefusedError` (status and the helper's `error` text) on a non-2xx answer, rather than
  piping the refusal into the log. `uploadStore.ts`'s `settledStatus` ends each run: a failure or
  cancel the log names wins, then success needs the path's marker (`UPLOAD_SUCCESS` for
  `Upload complete.`, `SHOW_UPLOAD_SUCCESS` for the show upload's `All done`, `CARD_WRITE_SUCCESS` for
  `Card written`), and a stream that ends without one is an error. A new success line in
  `firmware.py` or `sd_card.py` must keep its marker, or every run of that path reads as failed.
  Telemetry, flashed-link and stream-receiver records follow only a Done run. The
  [browser–helper contract](testing.md#browserhelper-contract) records the helper's real streams
  and replays them through this code.
- **`GET /api/serial/ports?quick=1`** lists ports from pyserial alone and never runs
  `arduino-cli board list`, which opens every port and would fight the serial monitor. The open
  Upload tab polls it every 3 s (`uploadStore.checkPorts`); the full scan names ports when a popup
  opens. An automatic port pick never takes a port another board of the project uploads through, and
  a second board with no saved target starts with no port.

## Desktop packaging

- **macOS signing is decided by the environment, in `desktop/build.py` alone.**
  `FLS_MACOS_SIGN_IDENTITY` switches every `codesign` call (`codesign_command`)
  and both PyInstaller builds (`pyinstaller_signing_args`) from ad hoc to the
  Developer ID with the hardened runtime. A binary added to the bundle must be
  signed through one of those two, or notarization rejects the whole app.
  Never sign the bundle with `--deep`: it would replace the signatures
  PyInstaller gave the libraries. Notarize and staple before
  `archive_bundle`, because stapling changes the `.app` and the checksum is
  taken from the ZIP. See [macOS signing](../../release/macos-signing.md).

## Saves and the local boundary

- **Project saves are atomic and ordered.** They hold `_project_file_lock` across revision
  comparison, atomic replacement and rename cleanup; listing and deletion share it. An older
  `updatedAt` cannot overwrite a newer workspace. Write to a unique non-JSON temporary file and
  replace only after the whole JSON is ready. Pattern saves and the Save As dialog use the same
  `_write_json_atomically` (flush and fsync before the replace); a pattern save writes its new file
  before removing a stale copy under an older name, and pattern saves, listing and deletion hold
  `_pattern_file_lock`, so two overlapping renames cannot delete both files. Listing coerces a
  missing or non-numeric timestamp to 0; a save with a present but non-numeric `updatedAt` is refused
  with 400 so it can never defeat the stale guard.
- **Newest is not enough: a save also names its base.** Each browser copy carries `diskBase`, the
  `updatedAt` of the disk version it descends from (stamped by `reconcileProjectsFromDisk` and on
  every acknowledged save, never written to the file). A save sends it as `baseUpdatedAt`, counting
  the tab's own unacknowledged saves (`sentByThisTab`; the sync journal's `sent` carries them across a
  reload). `save_project` refuses with `conflict` when the file is newer than that base, and reconcile
  keeps such a copy beside the file as "(browser copy)". A copy with **no** base counts as stale too,
  on both sides, because localStorage could not hold its stamp: `save_project` refuses a base-less
  save over an existing file and `editedFromStaleBase` keeps it as "(browser copy)". This is why a
  blank or small stale copy (localStorage quota exceeded while the helper was deaf) can never replace
  a large project (seen twice on 2026-10-30). When a save reaches neither the helper nor the browser,
  the status bar says so.
- **A file opened by hand checks the folder before its first save.** `addOpenedProject` stamps
  `diskBase` from the file, but the folder may hold another version, older ones included, so the copy
  carries `unseenFile` until a listing is read. A different or unreadable version there drops the
  base, and the two are kept as for any copy with no base. Nothing is sent while the folder cannot be
  listed.
- **A refused save is never a base, and a refresh never re-bases the canvas.** `forkedOnDisk` marks a
  project whose file holds someone else's save; `saveBase` then ignores `sentByThisTab`, or the next
  autosave would name the refused one and get through. The Projects window's refresh keeps the open
  project's own list entry when the file is newer, because the canvas still shows the older graph.
- **A delete never reports success while the item's file may remain.** A locked file cannot say
  whose it is, so `_remember_files` records each read file's id, size and mtime in
  `.files-seen.json` beside the trust ledger. Only a file never read, or changed since it was read
  as another's, can fail the delete of an id that has no file.
- **A vendored library is judged by version, not by presence.** Every fbuild `_ensure_*` check compares
  the copy with its pin (`_vendored_library_matches_pin`, or the library's own `*_matches_pin`), so
  moving a pin replaces the copy. ESP32-audioI2S states the wrong version of itself and relies on
  `.fls-version`.
- **The browser copy lives in IndexedDB, written behind.** `browserProjectDb.ts` holds one record per
  project and per recovery snapshot; the store's in-memory list is the live copy and `persist` queues
  a write of only the records whose identity changed (`storedProjects`). `hydrateProjectStorage` runs
  in `main.tsx` before the first render: it merges IndexedDB with whatever localStorage still holds
  (newer `updatedAt` wins), writes the result in one transaction, and removes the localStorage list
  and snapshots only after that commit. Any failure, or no IndexedDB, leaves the localStorage path in
  use and the next load tries again. localStorage still takes the open project synchronously
  (`CURRENT_WORKSPACE_KEY`), because a closing tab cannot wait for a transaction; the next load takes
  whichever copy is newer. Tabs announce a committed write on a `BroadcastChannel` and the receiver
  runs the same `mergeOtherTabProjects` rules the `storage` event used. The sync journal and the
  reconcile rules above are unchanged. Tests: `projectStoreDb.test.ts` (uses `fake-indexeddb`).
- **A close waits for a save that is nowhere yet.** There is no "save changes?" prompt, because
  autosave and the hide flush cover it. The one hole is a project too big for the localStorage spare
  copy whose IndexedDB write and helper save are both still in flight: `saveAtRiskOnExit()` is true
  only then, and `App.tsx` answers `beforeunload` with the browser's own prompt, during which the
  writes finish. WebView2 never runs `beforeunload`, so the desktop launcher's `SaveBeforeClose`
  refuses the first close, hides the window, calls the page's `__flsFinishSaving`, polls
  `__flsSavesFinished` (5 s limit) and then destroys the window. Rename those two globals on both
  sides together; `test_the_page_defines_what_the_close_calls` holds them.
- **The helper keeps an in-memory index of the Projects folder.** One entry per file (id,
  `updatedAt`, format version, hash, whether it can be listed) is reused while the file's size,
  mtime and inode are unchanged, so an autosave parses only the file it writes. The listing sends
  each file's bytes unchanged in one raw response; only files this helper did not write are parsed,
  to clear `trusted`. A file holding NaN or Infinity is left out rather than failing the listing.
- **The desktop page finds its helper through `/helper-origin.js`.** `index.html` loads it before
  any module; the desktop helper answers with `window.__FLS_HELPER_ORIGIN__ = location.origin`, so
  `BACKEND_URL` follows `FLS_DESKTOP_PORT`. Everywhere else the empty `public/helper-origin.js` leaves
  `localhost:8008`. It stays out of the precache, or the service worker would answer for the helper.
- **Native file dialogs run one at a time.** A second request answers 409 `{busy: true, error}`; Open
  Project File shows the error, Save As falls back to the browser picker. A dialog nobody answers is
  closed after 600 s and reads as cancelled. Windows Open and Save share one topmost owner form.
  macOS uses `osascript` (`choose file`, paths passed as arguments), never Tk off the main thread.
- **`projectStore.refreshFromDisk` compares a pending browser save with the disk revision before
  retrying it.** A stale localStorage snapshot must never overwrite a newer helper save because its
  journal entry survived pagehide. Disk wins when its `updatedAt` is equal or newer.
- **One shape check for every project from outside the tab.** `sanitizeProject` (`projectFileIO.ts`)
  serves Open Project File and the helper's Projects listing; `sanitizeWorkspacePayload` beneath it
  also serves share links. A node without an id or `nodeType` is dropped; a missing position or
  non-object properties is repaired, since React Flow throws on a node with no position. A listed
  entry with no id is left out. Trust stays the caller's decision: a file is opened untrusted, a
  folder entry keeps its flag.
- **A file never opens over a project with its id.** `addOpenedProject` opens it beside the
  original under a fresh id and a free name (`Rig 2`); `upsertProject` still replaces by id for
  Save As and the helper dialog.
- **The current project changes in the same tick as its graph loads.** Pass the switch, open or
  delete as `loadWorkspaceAfterParts`'s `beforeLoad`; set before the parts await, the old graph
  sits under the new current project and an autosave writes it there.
- **Tabs share one project list.** Every write is the whole list, so each tab takes another's
  write from the `storage` event (`mergeOtherTabProjects`: newest copy per project, a project the
  other tab dropped goes unless it is open here) and writes back only when it holds something newer.
  The Pattern Library takes the other tab's list as it stands. An autosave or hide flush of an
  unchanged graph writes nothing (`saveCurrentWorkspace` compares the workspace JSON), the hide flush
  runs only with an autosave pending, and autosave waits at most 60 s under steady editing. A save
  the person asks for always writes.
- **A full localStorage is said, not swallowed.** `persist` clears the recovery snapshots and
  retries, then reports. Project bodies and snapshots are in IndexedDB now (above), so this is the
  path for a browser without it and for the open project's synchronous copy.
  Snapshots carry the project id and Recover lists only the open project's.
- **Music audio lives in IndexedDB until no project names it.** `removeUnusedMusicFiles` runs once
  at boot, after undo is cleared, with every id a project, snapshot or the open library names;
  removing a track from a library deletes nothing on the spot, since a duplicate, an undo or a
  snapshot can still name it. The `saved` store's timestamps keep anything under an hour old, which
  another tab may have added and not yet autosaved. A failed write is reported.
- **The dev server restarts a deaf helper.** `vite-plugin-upload-helper.ts` probes 8008 every 15 s
  and starts a helper after three failed probes, but only once the port has answered before (a broken
  install is reported once, not respawned). It kills only a helper it started. It watches even when a
  helper was already listening at start, because a config change restarts the dev server, which kills
  its helper, and the new plugin instance can probe before the old helper exits and spawn nothing.
  The probe is a TCP connect, so a long compile cannot trigger it. The helper has been seen alive
  with no listening socket (2026-10-28, 2026-10-30), cause unconfirmed.
- **Only a server whose page talks to 8008 starts a helper.** With `VITE_BACKEND_URL` pointing
  elsewhere (the Browser-pane preview sets `http://127.0.0.1:1`), the plugin starts and watches
  nothing; otherwise a preview's watcher would take 8008 whenever the real helper restarted.
- **Every route checks for a local `Origin`, GETs included**: a cross-site page must not run
  `arduino-cli board list` through `/api/serial/ports`. A GET with no `Origin` passes only when
  `Sec-Fetch-Site` is absent, `same-origin` or `none` (direct navigation, the launcher's probe, curl).
  `/api/health` stays open as the liveness probe.
