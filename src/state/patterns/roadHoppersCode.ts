// Road Hoppers: the Code node C++ for an audio pattern of frogs crossing a busy
// road. Coloured blocks only: green frogs leap a cell at a time on the beat,
// cars and trucks run in their own lanes. The pattern graph (bundledAudioPack.ts)
// wires a beat hit into A and the music's drive into B.
//
// The same text compiles into the sketch and runs in the preview's Code
// sandbox, so it keeps to the C++ the sandbox translates (docs/design/code-node.md):
// parallel arrays rather than structs, explicit (int) casts on every integer
// division, and an `rh` prefix on every name so nothing collides with the sketch.

export const ROAD_HOPPERS_GLOBAL = `// Road Hoppers: frogs cross a busy road, leaping on the beat.
// A = beat hit (0..1). B = drive (0..1): more frogs and traffic as it rises.
#define RH_MAXV 64
#define RH_MAXF 24
#define RH_MAXR 64
#define RH_K1 1.4
#define RH_K2 2.6

int rhCell = 1;            // pixels per cell: 1 on 16x16, 2 on 32x32
int rhCols = 16;           // cells across
int rhRows = 16;           // cells down; row 0 is the far verge
bool rhReady = false;
float rhLastT = 0;
float rhNow = 0;

// Lanes: 0 = grass (start, median, far verge), 1 = road.
int rhKind[RH_MAXR];
float rhDir[RH_MAXR];
float rhSpeed[RH_MAXR];    // cells per second at drive 0
float rhNextCar[RH_MAXR];
float rhBusy[RH_MAXR];    // a lane carries traffic once drive passes this

// Vehicles share their lane's speed, so they never catch each other.
bool rhVOn[RH_MAXV];
int rhVLane[RH_MAXV];
float rhVX[RH_MAXV];       // left edge, pixels
float rhVLen[RH_MAXV];     // pixels
int rhVR[RH_MAXV];
int rhVG[RH_MAXV];
int rhVB[RH_MAXV];

// Frogs: 0 none, 1 crossing, 2 run over, 3 safely across.
int rhFState[RH_MAXF];
int rhFCol[RH_MAXF];
int rhFRow[RH_MAXF];
float rhFLeapAt[RH_MAXF];  // pending leap time, or -1
float rhFSince[RH_MAXF];   // time of the last landing or state change
float rhFCare[RH_MAXF];    // chance each leap is a careful one
bool rhFDazed[RH_MAXF];    // after a careless leap: no dodging until the next
int rhFRed[RH_MAXF];
int rhFGreen[RH_MAXF];
float rhNextFrog = 0;
int rhCrossed = 0;
int rhRunOver = 0;
int rhDodges = 0;

// Beat: an onset when A jumps, re-armed once it falls back.
bool rhArmed = true;
float rhBeatAt = -10;
float rhRealBeatAt = -10;
float rhBeatGap = 0.6;

// Float minimum and maximum: the board's min and max refuse a float beside a
// double literal, so every mixed comparison goes through these.
float rhLo(float x, float y) { return x < y ? x : y; }
float rhHi(float x, float y) { return x > y ? x : y; }

float rhRand() { return random(10000) / 10000.0; }

// Seconds to the frog's next chance to leap: the next beat, or the slow walk
// that stands in for beats on quiet music.
float rhStep() { return rhNow - rhRealBeatAt > 1.5 ? 0.8 : rhLo(1.1, rhBeatGap); }

// How long a landing must stay clear: past the next chance, since a frog in
// danger always takes it.
float rhSafeFor() { return rhStep() + 0.2; }

float rhPxSpeed(int r, float drive) { return rhDir[r] * rhSpeed[r] * (0.7 + 0.4 * drive) * rhCell; }

void rhSpawnCar(int r, float drive) {
  int slot = -1;
  for (int v = 0; v < RH_MAXV; v++) if (!rhVOn[v]) { slot = v; break; }
  if (slot < 0) return;
  bool truck = rhRand() < 0.3;
  float len = (truck ? 3 + (int)(rhRand() * 2) : 2) * rhCell;
  // Every gap stays wide enough for a frog to sit out two leaps in it, so the
  // road can always be crossed, however busy.
  float gap = (abs(rhPxSpeed(r, drive)) / rhCell * 1.8 * rhSafeFor() + 2.0) * rhCell;
  for (int v = 0; v < RH_MAXV; v++) {
    if (!rhVOn[v] || rhVLane[v] != r) continue;
    if (rhDir[r] > 0 && rhVX[v] < gap) return;
    if (rhDir[r] < 0 && rhVX[v] + rhVLen[v] > WIDTH - gap) return;
  }
  int pick = (int)(rhRand() * 5);
  int cr[5] = {255, 255, 40, 230, 210};
  int cg[5] = {30, 190, 90, 40, 210};
  int cb[5] = {20, 0, 255, 200, 230};
  int tr[3] = {255, 0, 150};
  int tg[3] = {110, 200, 60};
  int tb[3] = {0, 230, 255};
  rhVOn[slot] = true;
  rhVLane[slot] = r;
  rhVLen[slot] = len;
  rhVX[slot] = rhDir[r] > 0 ? -len : WIDTH;
  if (truck) { pick = pick % 3; rhVR[slot] = tr[pick]; rhVG[slot] = tg[pick]; rhVB[slot] = tb[pick]; }
  else { rhVR[slot] = cr[pick]; rhVG[slot] = cg[pick]; rhVB[slot] = cb[pick]; }
}

void rhTraffic(float dt, float drive) {
  for (int v = 0; v < RH_MAXV; v++) {
    if (!rhVOn[v]) continue;
    rhVX[v] += rhPxSpeed(rhVLane[v], drive) * dt;
    if (rhVX[v] > WIDTH + 1 || rhVX[v] + rhVLen[v] < -1) rhVOn[v] = false;
  }
  for (int r = 0; r < rhRows; r++) {
    if (rhKind[r] == 0 || rhNow < rhNextCar[r]) continue;
    // Quiet music opens only some lanes; driving music fills them all.
    if (rhBusy[r] < 0.3 + 0.8 * drive) rhSpawnCar(r, drive);
    // Busier music sends vehicles closer together.
    rhNextCar[r] = rhNow + (RH_K1 + rhRand() * RH_K2) / (0.35 + 0.9 * drive);
  }
}

void rhSetup() {
  rhCell = max(1, (int)(min(WIDTH, HEIGHT) / 16));
  rhCols = (int)(WIDTH / rhCell);
  rhRows = min(RH_MAXR, (int)(HEIGHT / rhCell));
  int median = rhRows >= 10 ? (int)(rhRows / 2) : -1;
  for (int r = 0; r < rhRows; r++) {
    rhKind[r] = (r == 0 || r == rhRows - 1 || r == median) ? 0 : 1;
    rhDir[r] = (r % 2 == 0) ? 1 : -1;
    rhSpeed[r] = 1.2 + rhRand() * 2.0;
    rhNextCar[r] = 0;
    rhBusy[r] = rhRand();
  }
  for (int v = 0; v < RH_MAXV; v++) rhVOn[v] = false;
  for (int f = 0; f < RH_MAXF; f++) rhFState[f] = 0;
  // Start with traffic already flowing.
  for (int i = 0; i < 240; i++) { rhNow += 0.033; rhTraffic(0.033, 0.4); }
}

// The first time, from FROM seconds on, that a vehicle covers cell (c, r), or
// LIMIT if none does before then. Grass is always safe.
float rhTimeToHit(int c, int r, float from, float limit, float drive) {
  if (rhKind[r] == 0) return limit;
  float x0 = (c - 0.15) * rhCell;
  float x1 = (c + 1.15) * rhCell;
  float sp = rhPxSpeed(r, drive);
  float best = limit;
  for (int v = 0; v < RH_MAXV; v++) {
    if (!rhVOn[v] || rhVLane[v] != r) continue;
    float s1 = (x0 - (rhVX[v] + rhVLen[v])) / sp;
    float s2 = (x1 - rhVX[v]) / sp;
    if (rhHi(s1, s2) <= from) continue;
    best = rhLo(best, rhHi(from, rhLo(s1, s2)));
  }
  // A vehicle due to enter this lane counts too, as the longest truck.
  float wait = rhHi(0, rhNextCar[r] - rhNow);
  float len = 4.0 * rhCell;
  float enter = sp > 0 ? -len : WIDTH;
  float s1 = wait + (x0 - (enter + len)) / sp;
  float s2 = wait + (x1 - enter) / sp;
  if (rhHi(s1, s2) > from) best = rhLo(best, rhHi(from, rhLo(s1, s2)));
  return best;
}

bool rhFree(int f, int c, int r) {
  if (c < 0 || c >= rhCols || r < 0 || r >= rhRows) return false;
  for (int g = 0; g < RH_MAXF; g++) if (g != f && rhFState[g] == 1 && rhFCol[g] == c && rhFRow[g] == r) return false;
  return true;
}

// A landing is better when the frog can leap on from it to somewhere safe at
// its next chance, so it does not walk into a lane with no way out.
bool rhWayOut(int f, int c, int r, float drive) {
  float t0 = rhStep();
  float t1 = t0 + rhSafeFor();
  if (rhFree(f, c, r - 1) && rhTimeToHit(c, r - 1, t0, t1, drive) >= t1) return true;
  if (rhFree(f, c - 1, r) && rhTimeToHit(c - 1, r, t0, t1, drive) >= t1) return true;
  if (rhFree(f, c + 1, r) && rhTimeToHit(c + 1, r, t0, t1, drive) >= t1) return true;
  if (rhFree(f, c, r + 1) && rhTimeToHit(c, r + 1, t0, t1, drive) >= t1) return true;
  return rhTimeToHit(c, r, t0, t1, drive) >= t1;
}

void rhLeap(int f, float drive) {
  int c = rhFCol[f];
  int r = rhFRow[f];
  // Each landing must stay clear until the frog's next leap could come.
  float need = rhSafeFor();
  int side = rhRand() < 0.5 ? -1 : 1;
  // Forward, the two sides, back, stay put; in an order that sometimes dances.
  int mc[5];
  int mr[5];
  float d = rhRand();
  if (d < 0.7) { mc[0] = c; mr[0] = r - 1; mc[1] = c + side; mr[1] = r; mc[2] = c - side; mr[2] = r; mc[3] = c; mr[3] = r; mc[4] = c; mr[4] = r + 1; }
  else if (d < 0.93) { mc[0] = c + side; mr[0] = r; mc[1] = c; mr[1] = r - 1; mc[2] = c - side; mr[2] = r; mc[3] = c; mr[3] = r; mc[4] = c; mr[4] = r + 1; }
  else { mc[0] = c; mr[0] = r + 1; mc[1] = c + side; mr[1] = r; mc[2] = c; mr[2] = r - 1; mc[3] = c - side; mr[3] = r; mc[4] = c; mr[4] = r; }
  int nc = c;
  int nr = r;
  bool careless = rhRand() > rhFCare[f];
  rhFDazed[f] = false;
  if (careless && rhFree(f, c, r - 1)) {
    // A careless leap: straight ahead without looking, and no dodging after.
    nr = r - 1;
    rhFDazed[f] = true;
  } else {
    // First choice: safe with a way out. Then safe. Then whatever lasts longest.
    float bestT = -1;
    int safeK = -1;
    for (int k = 0; k < 5; k++) {
      bool stay = mc[k] == c && mr[k] == r;
      if (!stay && !rhFree(f, mc[k], mr[k])) continue;
      float hit = rhTimeToHit(mc[k], mr[k], 0, need, drive);
      if (hit >= need) {
        if (rhWayOut(f, mc[k], mr[k], drive)) { safeK = k; break; }
        if (safeK < 0) safeK = k;
      }
      if (hit > bestT) { bestT = hit; nc = mc[k]; nr = mr[k]; }
    }
    if (safeK >= 0) { nc = mc[safeK]; nr = mr[safeK]; }
  }
  if (nc != c || nr != r) {
    rhFCol[f] = nc;
    rhFRow[f] = nr;
    rhFSince[f] = rhNow;
  }
  if (rhFRow[f] == 0) { rhFState[f] = 3; rhFSince[f] = rhNow; rhCrossed++; }
}

void rhFrogs(float drive) {
  int alive = 0;
  for (int f = 0; f < RH_MAXF; f++) {
    if (rhFState[f] == 1) alive++;
    // The run-over splat and the safe glow fade, then the frog is gone.
    if (rhFState[f] == 2 && rhNow - rhFSince[f] > 0.4) rhFState[f] = 0;
    if (rhFState[f] == 3 && rhNow - rhFSince[f] > 0.8) rhFState[f] = 0;
  }
  // More frogs set out as the music drives harder.
  int target = min(RH_MAXF, 2 + (int)(drive * rhCols * 0.4));
  if (alive < target && rhNow >= rhNextFrog) {
    int c = (int)(rhRand() * rhCols);
    int slot = -1;
    for (int f = 0; f < RH_MAXF; f++) if (rhFState[f] == 0) { slot = f; break; }
    if (slot >= 0 && rhFree(-1, c, rhRows - 1)) {
      rhFState[slot] = 1;
      rhFCol[slot] = c;
      rhFRow[slot] = rhRows - 1;
      rhFLeapAt[slot] = -1;
      rhFDazed[slot] = false;
      rhFSince[slot] = rhNow;
      rhFCare[slot] = 0.985 + rhRand() * 0.012;
      rhFRed[slot] = 20 + (int)(rhRand() * 70);
      rhFGreen[slot] = 200 + (int)(rhRand() * 55);
    }
    rhNextFrog = rhNow + (0.35 + rhRand() * 0.9) * (1.3 - 0.7 * drive);
  }
  for (int f = 0; f < RH_MAXF; f++) {
    if (rhFState[f] != 1) continue;
    // Off the beat, a frog leaps only to dodge a vehicle about to reach it.
    if (rhFLeapAt[f] < 0 && !rhFDazed[f] && rhTimeToHit(rhFCol[f], rhFRow[f], 0, 0.2, drive) < 0.12) { rhFLeapAt[f] = rhNow; rhDodges++; }
    if (rhFLeapAt[f] >= 0 && rhNow >= rhFLeapAt[f]) { rhFLeapAt[f] = -1; rhLeap(f, drive); }
    if (rhFState[f] != 1 || rhKind[rhFRow[f]] == 0) continue;
    float x0 = (rhFCol[f] + 0.2) * rhCell;
    float x1 = (rhFCol[f] + 0.8) * rhCell;
    for (int v = 0; v < RH_MAXV; v++) {
      if (!rhVOn[v] || rhVLane[v] != rhFRow[f]) continue;
      if (rhVX[v] < x1 && rhVX[v] + rhVLen[v] > x0) { rhFState[f] = 2; rhFSince[f] = rhNow; rhRunOver++; break; }
    }
  }
}

void rhBeat(float hit, float drive) {
  bool beat = false;
  if (rhArmed && hit > 0.32 && rhNow - rhBeatAt > 0.2) {
    rhArmed = false;
    beat = true;
    float gap = rhNow - rhRealBeatAt;
    if (gap > 0.25 && gap < 1.5) rhBeatGap = rhBeatGap * 0.7 + gap * 0.3;
    rhRealBeatAt = rhNow;
  }
  if (hit < 0.15) rhArmed = true;
  // Quiet music still walks the frogs across, at an easy pace.
  if (!beat && rhNow - rhBeatAt > (rhNow - rhRealBeatAt > 1.5 ? 0.8 : 1.1)) beat = true;
  if (!beat) return;
  rhBeatAt = rhNow;
  // Not every frog leaps on every beat, and those that do scatter like popcorn.
  float spread = rhLo(0.3, rhBeatGap * 0.5);
  for (int f = 0; f < RH_MAXF; f++) {
    if (rhFState[f] != 1 || rhFLeapAt[f] >= 0) continue;
    // A frog with a vehicle due before the beat after next leaps at once.
    if (rhTimeToHit(rhFCol[f], rhFRow[f], 0, 2, drive) < rhSafeFor()) rhFLeapAt[f] = rhNow + rhRand() * 0.06;
    else if (rhRand() < 0.8) rhFLeapAt[f] = rhNow + rhRand() * spread;
  }
}

void rhBlock(int c, int r, int red, int green, int blue) {
  for (int y = r * rhCell; y < (r + 1) * rhCell && y < HEIGHT; y++)
    for (int x = c * rhCell; x < (c + 1) * rhCell && x < WIDTH; x++)
      leds[y * WIDTH + x] = CRGB(red, green, blue);
}

void rhDraw() {
  for (int y = 0; y < HEIGHT; y++) {
    int r = (int)(y / rhCell);
    for (int x = 0; x < WIDTH; x++) {
      if (r >= rhRows) leds[y * WIDTH + x] = CRGB(0, 0, 0);
      else if (rhKind[r] == 0) leds[y * WIDTH + x] = CRGB(3, 34, 10);
      // Lanes alternate two shades of asphalt, so each reads as its own road.
      else if (r % 2 == 0) leds[y * WIDTH + x] = CRGB(9, 9, 14);
      else leds[y * WIDTH + x] = CRGB(4, 4, 7);
    }
  }
  // Vehicles glide a fraction of a pixel at a time, with a pale front bumper.
  for (int v = 0; v < RH_MAXV; v++) {
    if (!rhVOn[v]) continue;
    int r = rhVLane[v];
    float tail = rhVX[v];
    float nose = rhVX[v] + rhVLen[v];
    int front = rhDir[r] > 0 ? (int)(nose - 0.001) : (int)(tail);
    for (int x = max(0, (int)(tail)); x < WIDTH && x < nose; x++) {
      float cover = rhLo(x + 1, nose) - rhHi(x, tail);
      if (cover <= 0) continue;
      int red = rhVR[v];
      int green = rhVG[v];
      int blue = rhVB[v];
      if (x == front && rhVLen[v] > 2) { red = (red + 255) / 2; green = (green + 230) / 2; blue = (blue + 180) / 2; }
      for (int y = r * rhCell; y < (r + 1) * rhCell; y++) {
        CRGB under = leds[y * WIDTH + x];
        leds[y * WIDTH + x] = CRGB((int)(under.r + (red - under.r) * cover), (int)(under.g + (green - under.g) * cover), (int)(under.b + (blue - under.b) * cover));
      }
    }
  }
  for (int f = 0; f < RH_MAXF; f++) {
    float age = rhNow - rhFSince[f];
    if (rhFState[f] == 1) {
      // A landing flashes bright, so scattered leaps pop.
      float pop = age < 0.14 ? 1 - age / 0.14 : 0;
      rhBlock(rhFCol[f], rhFRow[f], (int)(rhFRed[f] + (200 - rhFRed[f]) * pop), (int)(rhFGreen[f] + (255 - rhFGreen[f]) * pop), (int)(20 + 140 * pop));
    } else if (rhFState[f] == 2) {
      float k = 1 - age / 0.4;
      rhBlock(rhFCol[f], rhFRow[f], (int)(255 * k), (int)(40 * k), (int)(30 * k));
    } else if (rhFState[f] == 3) {
      float k = 1 - age / 0.8;
      rhBlock(rhFCol[f], rhFRow[f], (int)(120 * k), (int)(255 * k), (int)(90 * k));
    }
  }
}`

export const ROAD_HOPPERS_LOOP = `float rhDt = t - rhLastT;
rhLastT = t;
if (!rhReady) { rhSetup(); rhReady = true; rhDt = 0; }
// A jump in time (a seek, a pause) moves the scene one ordinary frame.
if (rhDt < 0 || rhDt > 0.1) rhDt = 0.033;
rhNow += rhDt;
float rhDrive = constrain(b, 0.0, 1.0);
rhBeat(a, rhDrive);
rhTraffic(rhDt, rhDrive);
rhFrogs(rhDrive);
rhDraw();`
