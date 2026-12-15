// Sky Siege: the Code node C++ for an audio pattern in the fixed-shooter genre.
// A fleet of small drones marches side to side on the beat, stepping down at
// each edge and dropping bombs; a cannon at the bottom dodges and fires back on
// the beat from behind crumbling shields. The drone, cannon and saucer shapes
// are this pattern's own small block sprites. The pattern graph
// (bundledAudioPack.ts) wires a beat hit into A and the music's drive into B.
//
// The same text compiles into the sketch and runs in the preview's Code
// sandbox, so it keeps to the C++ the sandbox translates (docs/design/code-node.md):
// parallel arrays rather than structs, no reference parameters, explicit (int)
// casts on integer division, float-only min and max, and an `ss` prefix on
// every name so nothing collides with the sketch.

export const SKY_SIEGE_GLOBAL = `// Sky Siege: a drone fleet marches on the beat; the cannon fires back on it.
// A = beat hit (0..1). B = drive (0..1): a bigger fleet, more bombs, a saucer.
#define SS_MAXD 40
#define SS_MAXS 3
#define SS_MAXB 12
#define SS_MAXP 72
#define SS_MAXW 128
#define SS_STARS 14

// Layout, in units of ssK pixels: 1 on 16x16 and 32x32, 2 on 64x64.
int ssK = 1;
int ssGW = 32;
int ssGH = 32;
bool ssBig = true;        // 5x4 sprites; 3x2 on small panels
int ssSW = 5;
int ssSH = 4;
int ssCW = 5;             // cannon width
int ssPitchX = 7;
int ssPitchY = 5;
int ssFleetTop = 4;
int ssShieldY = 24;
int ssShieldH = 3;
int ssCannonY = 29;
int ssGroundY = 31;
int ssSaucerY = 1;
bool ssReady = false;
float ssLastT = 0;
float ssNow = 0;

// Sprites as row bitmasks, leftmost pixel in the high bit. Two frames each,
// swapped on every march step. Big: [kind * 8 + frame * 4 + row].
int ssBigSprite[24] = {14, 21, 31, 10,  14, 21, 31, 17,
                       4, 31, 21, 10,   4, 31, 21, 17,
                       21, 31, 14, 10,  21, 31, 14, 4};
// Small: [kind * 4 + frame * 2 + row].
int ssSmallSprite[12] = {7, 5,  7, 2,
                         2, 7,  5, 7,
                         5, 7,  2, 7};
int ssKindR[3] = {60, 255, 255};
int ssKindG[3] = {140, 160, 50};
int ssKindB[3] = {255, 0, 190};

// Fleet: drone d sits at column d % ssCols, row d / ssCols.
int ssCols = 4;
int ssRowsN = 3;
int ssAlive[SS_MAXD];
int ssFleetX = 0;
int ssFleetY = 0;
int ssDir = 1;
int ssFrame = 0;
int ssLeft = 0;
int ssTotal = 0;
int ssMinX = 0;
int ssMaxX = 0;
int ssMaxY = 0;
// 0 playing, 1 cleared, 2 landed, 3 arriving.
int ssState = 3;
float ssStateAt = 0;
float ssArriveAt = 0;

uint8_t ssShield[SS_MAXW * 3];

float ssCX = 0;
bool ssCAlive = true;
float ssCDeadAt = 0;
float ssMuzzleAt = -10;
float ssTarget = 0;
bool ssAligned = false;

int ssSOn[SS_MAXS];
int ssSX[SS_MAXS];
float ssSY[SS_MAXS];
int ssBOn[SS_MAXB];
int ssBX[SS_MAXB];
float ssBY[SS_MAXB];
float ssNextBomb = 0;

int ssPOn[SS_MAXP];
float ssPX[SS_MAXP];
float ssPY[SS_MAXP];
float ssPVX[SS_MAXP];
float ssPVY[SS_MAXP];
float ssPBorn[SS_MAXP];
int ssPR[SS_MAXP];
int ssPG[SS_MAXP];
int ssPB[SS_MAXP];

bool ssUOn = false;
float ssUX = 0;
int ssUDir = 1;
float ssNextSaucer = 12;

int ssStarX[SS_STARS];
int ssStarY[SS_STARS];
float ssStarPhase[SS_STARS];

// Beat: an onset when A jumps, re-armed once it falls back.
bool ssArmed = true;
float ssBeatAt = -10;
float ssRealBeatAt = -10;
float ssBeatGap = 0.6;
float ssHalfAt = -1;

int ssCleared = 0;
int ssLanded = 0;
int ssCannonLost = 0;
int ssKills = 0;

float ssLo(float x, float y) { return x < y ? x : y; }
float ssHi(float x, float y) { return x > y ? x : y; }
float ssRand() { return random(10000) / 10000.0; }

int ssKindOf(int d) { return 2 - (int)(d / ssCols) % 3; }
int ssDX(int d) { return ssFleetX + (d % ssCols) * ssPitchX; }
int ssDY(int d) { return ssFleetY + (int)(d / ssCols) * ssPitchY; }

int ssRowMask(int kind, int row) {
  if (ssBig) return ssBigSprite[kind * 8 + ssFrame * 4 + row];
  return ssSmallSprite[kind * 4 + ssFrame * 2 + row];
}

// Pixel-exact: is unit (x, y) a lit pixel of drone d?
bool ssDroneHas(int d, int x, int y) {
  int lx = x - ssDX(d);
  int ly = y - ssDY(d);
  if (lx < 0 || lx >= ssSW || ly < 0 || ly >= ssSH) return false;
  return ((ssRowMask(ssKindOf(d), ly) >> (ssSW - 1 - lx)) & 1) == 1;
}

void ssBurst(float x, float y, int red, int green, int blue, int count) {
  for (int i = 0; i < count; i++) {
    int slot = -1;
    for (int p = 0; p < SS_MAXP; p++) if (!ssPOn[p]) { slot = p; break; }
    if (slot < 0) return;
    float ang = ssRand() * 6.2832;
    float spd = 4 + ssRand() * 10;
    ssPOn[slot] = 1;
    ssPX[slot] = x;
    ssPY[slot] = y;
    ssPVX[slot] = cos(ang) * spd;
    ssPVY[slot] = sin(ang) * spd;
    ssPBorn[slot] = ssNow;
    ssPR[slot] = red;
    ssPG[slot] = green;
    ssPB[slot] = blue;
  }
}

void ssBuildShields() {
  for (int i = 0; i < SS_MAXW * 3; i++) ssShield[i] = 0;
  int count = ssGW >= 44 ? 4 : 3;
  // Low domes.
  int big[3] = {14, 31, 31};
  int small[3] = {2, 7, 0};
  int w = ssBig ? 5 : 3;
  for (int n = 0; n < count; n++) {
    int left = (int)((n + 0.5) * ssGW / count) - (int)(w / 2);
    for (int row = 0; row < ssShieldH; row++) {
      int mask = ssBig ? big[row] : small[row];
      for (int col = 0; col < w; col++) {
        int x = left + col;
        if (x >= 0 && x < ssGW && ((mask >> (w - 1 - col)) & 1) == 1) ssShield[row * SS_MAXW + x] = 1;
      }
    }
  }
}

void ssNewWave(float drive) {
  int maxRows = ssBig ? 3 : 2;
  ssRowsN = min(maxRows, 2 + (int)(drive * 1.6));
  ssCols = min((int)(SS_MAXD / ssRowsN), (int)((ssGW - ssSW - 4) / ssPitchX) + 1);
  ssTotal = ssCols * ssRowsN;
  for (int d = 0; d < SS_MAXD; d++) ssAlive[d] = d < ssTotal ? 1 : 0;
  ssLeft = ssTotal;
  int width = (ssCols - 1) * ssPitchX + ssSW;
  ssFleetX = (int)((ssGW - width) / 2);
  ssFleetY = ssFleetTop - ssRowsN * ssPitchY;
  ssDir = ssRand() < 0.5 ? -1 : 1;
  ssState = 3;
  ssArriveAt = ssNow;
  for (int s = 0; s < SS_MAXB; s++) ssBOn[s] = 0;
  ssBuildShields();
  ssNextBomb = ssNow + 1.5;
}

void ssSetup(float drive) {
  ssK = max(1, (int)(min(WIDTH, HEIGHT) / 32));
  ssGW = min(SS_MAXW, (int)(WIDTH / ssK));
  ssGH = (int)(HEIGHT / ssK);
  ssBig = ssGH >= 24;
  ssSW = ssBig ? 5 : 3;
  ssSH = ssBig ? 4 : 2;
  ssCW = ssBig ? 5 : 3;
  ssPitchX = ssSW + 2;
  ssPitchY = ssSH + 1;
  ssGroundY = ssGH - 1;
  ssCannonY = ssGH - 3;
  ssShieldH = ssBig ? 3 : 2;
  ssShieldY = ssCannonY - ssShieldH - (ssBig ? 2 : 0);
  ssFleetTop = ssBig ? 4 : 2;
  ssSaucerY = ssBig ? 1 : 0;
  for (int i = 0; i < SS_STARS; i++) {
    ssStarX[i] = (int)(ssRand() * ssGW);
    ssStarY[i] = (int)(ssRand() * ssShieldY);
    ssStarPhase[i] = ssRand() * 6.2832;
  }
  for (int p = 0; p < SS_MAXP; p++) ssPOn[p] = 0;
  for (int s = 0; s < SS_MAXS; s++) ssSOn[s] = 0;
  ssCX = (ssGW - ssCW) / 2.0;
  ssNewWave(drive);
}

void ssBounds() {
  ssMinX = ssGW;
  ssMaxX = -1;
  ssMaxY = -1;
  for (int d = 0; d < ssTotal; d++) {
    if (!ssAlive[d]) continue;
    ssMinX = min(ssMinX, ssDX(d));
    ssMaxX = max(ssMaxX, ssDX(d) + ssSW - 1);
    ssMaxY = max(ssMaxY, ssDY(d) + ssSH - 1);
  }
}

// Drones grind away any shield they pass through.
void ssCrush() {
  for (int d = 0; d < ssTotal; d++) {
    if (!ssAlive[d]) continue;
    for (int y = ssDY(d); y < ssDY(d) + ssSH; y++) {
      if (y < ssShieldY || y >= ssShieldY + ssShieldH) continue;
      for (int x = ssDX(d); x < ssDX(d) + ssSW; x++) if (x >= 0 && x < ssGW) ssShield[(y - ssShieldY) * SS_MAXW + x] = 0;
    }
  }
}

// One march step: sideways, or down and about at an edge.
void ssMarch() {
  if (ssState != 0) return;
  ssBounds();
  if ((ssDir > 0 && ssMaxX + 1 >= ssGW) || (ssDir < 0 && ssMinX - 1 < 0)) { ssFleetY++; ssDir = -ssDir; }
  else ssFleetX += ssDir;
  ssFrame = 1 - ssFrame;
  ssCrush();
  ssBounds();
  if (ssMaxY >= ssCannonY - 1) { ssState = 2; ssStateAt = ssNow; ssLanded++; }
}

void ssFire() {
  if (!ssCAlive || ssState != 0) return;
  for (int s = 0; s < SS_MAXS; s++) {
    if (ssSOn[s]) continue;
    ssSOn[s] = 1;
    ssSX[s] = (int)(ssCX + ssCW / 2.0);
    ssSY[s] = ssCannonY - 1;
    ssMuzzleAt = ssNow;
    return;
  }
}

int ssShotsOut() {
  int n = 0;
  for (int s = 0; s < SS_MAXS; s++) n += ssSOn[s];
  return n;
}

// The beat's work: march, and fire if lined up on a drone or the saucer.
void ssOnBeat(float drive) {
  ssMarch();
  int allowed = drive > 0.6 ? 2 : 1;
  if (ssShotsOut() >= allowed) return;
  float centre = ssCX + ssCW / 2.0;
  if (ssUOn) {
    float travel = (ssCannonY - ssSaucerY) / 34.0;
    float ahead = ssUX + ssSW / 2.0 + ssUDir * 7.0 * travel;
    if (abs(ahead - centre) <= 1.5) { ssFire(); return; }
  }
  if (ssAligned) ssFire();
}

void ssBeat(float hit, float drive) {
  bool beat = false;
  if (ssArmed && hit > 0.32 && ssNow - ssBeatAt > 0.2) {
    ssArmed = false;
    beat = true;
    float gap = ssNow - ssRealBeatAt;
    if (gap > 0.25 && gap < 1.5) ssBeatGap = ssBeatGap * 0.7 + gap * 0.3;
    ssRealBeatAt = ssNow;
  }
  if (hit < 0.15) ssArmed = true;
  // Quiet music still marches the fleet, at an easy pace.
  if (!beat && ssNow - ssBeatAt > (ssNow - ssRealBeatAt > 1.5 ? 0.7 : 1.1)) beat = true;
  if (ssHalfAt >= 0 && ssNow >= ssHalfAt) { ssHalfAt = -1; ssOnBeat(drive); }
  if (!beat) return;
  ssBeatAt = ssNow;
  ssOnBeat(drive);
  // The last third of a fleet marches on the off-beat too, so a wave races to its end.
  if (ssLeft * 3 <= ssTotal) ssHalfAt = ssNow + ssLo(0.6, ssBeatGap) / 2;
}

void ssKill(int d) {
  ssAlive[d] = 0;
  ssLeft--;
  ssKills++;
  int kind = ssKindOf(d);
  ssBurst(ssDX(d) + ssSW / 2.0, ssDY(d) + ssSH / 2.0, ssKindR[kind], ssKindG[kind], ssKindB[kind], ssBig ? 9 : 6);
  if (ssLeft == 0) { ssState = 1; ssStateAt = ssNow; ssCleared++; }
}

void ssShots(float dt) {
  for (int s = 0; s < SS_MAXS; s++) {
    if (!ssSOn[s]) continue;
    int from = (int)(ssSY[s]);
    ssSY[s] -= 34 * dt;
    int to = (int)(floor(ssSY[s]));
    // Check every unit the shot passed this frame, so nothing is skipped.
    for (int y = from; y >= to && ssSOn[s]; y--) {
      if (y < 0) { ssSOn[s] = 0; break; }
      int x = ssSX[s];
      if (y >= ssShieldY && y < ssShieldY + ssShieldH && ssShield[(y - ssShieldY) * SS_MAXW + x]) {
        ssShield[(y - ssShieldY) * SS_MAXW + x] = 0;
        ssSOn[s] = 0;
        break;
      }
      if (ssUOn && y >= ssSaucerY && y < ssSaucerY + 2 && x >= (int)(ssUX) && x < (int)(ssUX) + ssSW) {
        ssUOn = false;
        ssSOn[s] = 0;
        ssBurst(ssUX + ssSW / 2.0, ssSaucerY + 0.5, 255, 40, 60, 18);
        ssBurst(ssUX + ssSW / 2.0, ssSaucerY + 0.5, 255, 220, 120, 10);
        break;
      }
      for (int d = 0; d < ssTotal; d++) {
        if (ssAlive[d] && ssDroneHas(d, x, y)) { ssKill(d); ssSOn[s] = 0; break; }
      }
    }
  }
}

void ssBombs(float dt, float drive) {
  if (ssState == 0 && ssNow >= ssNextBomb) {
    int pick = (int)(ssRand() * ssTotal);
    for (int n = 0; n < ssTotal; n++) {
      int d = (pick + n) % ssTotal;
      if (!ssAlive[d]) continue;
      // The lowest live drone in that column lets go.
      int low = d;
      for (int e = d + ssCols; e < ssTotal; e += ssCols) if (ssAlive[e]) low = e;
      for (int s = 0; s < SS_MAXB; s++) {
        if (ssBOn[s]) continue;
        ssBOn[s] = 1;
        ssBX[s] = ssDX(low) + (int)(ssSW / 2);
        ssBY[s] = ssDY(low) + ssSH;
        break;
      }
      break;
    }
    ssNextBomb = ssNow + (0.6 + ssRand() * 0.8) / (0.35 + 1.3 * drive);
  }
  for (int s = 0; s < SS_MAXB; s++) {
    if (!ssBOn[s]) continue;
    int from = (int)(ssBY[s]);
    ssBY[s] += 11 * dt;
    int to = (int)(ssBY[s]);
    for (int y = from; y <= to && ssBOn[s]; y++) {
      int x = ssBX[s];
      if (y >= ssGroundY) { ssBOn[s] = 0; ssBurst(x + 0.5, ssGroundY, 255, 90, 20, 2); break; }
      if (y >= ssShieldY && y < ssShieldY + ssShieldH && ssShield[(y - ssShieldY) * SS_MAXW + x]) {
        // A bomb bites a small chunk out.
        ssShield[(y - ssShieldY) * SS_MAXW + x] = 0;
        if (y + 1 < ssShieldY + ssShieldH) ssShield[(y + 1 - ssShieldY) * SS_MAXW + x] = 0;
        int side = x + (ssRand() < 0.5 ? -1 : 1);
        if (side >= 0 && side < ssGW) ssShield[(y - ssShieldY) * SS_MAXW + side] = 0;
        ssBOn[s] = 0;
        break;
      }
      int cx = (int)(ssCX + 0.5);
      if (ssCAlive && y >= ssCannonY && y <= ssCannonY + 1 && x >= cx && x < cx + ssCW) {
        ssBOn[s] = 0;
        ssCAlive = false;
        ssCDeadAt = ssNow;
        ssCannonLost++;
        ssBurst(cx + ssCW / 2.0, ssCannonY + 0.5, 60, 255, 90, 14);
        ssBurst(cx + ssCW / 2.0, ssCannonY + 0.5, 255, 255, 200, 6);
        break;
      }
    }
  }
}

// The cannon: dodge any bomb about to land on it, else slide under the
// nearest drone at the bottom of its column.
void ssCannon(float dt) {
  if (!ssCAlive) {
    if (ssNow - ssCDeadAt > 1.2) { ssCAlive = true; ssCX = (ssGW - ssCW) / 2.0; }
    return;
  }
  float centre = ssCX + ssCW / 2.0;
  float flee = 0;
  for (int s = 0; s < SS_MAXB; s++) {
    if (!ssBOn[s] || ssBY[s] < ssCannonY - (ssBig ? 9 : 5)) continue;
    if (ssBX[s] >= ssCX - 1.5 && ssBX[s] <= ssCX + ssCW + 0.5) flee = ssBX[s] + 0.5 < centre ? 1 : -1;
  }
  float want = centre;
  ssAligned = false;
  if (flee != 0) {
    want = centre + flee * 4;
    if (want < ssCW / 2.0 || want > ssGW - ssCW / 2.0) want = centre - flee * 4;
  } else if (ssState == 0) {
    float best = 1000;
    for (int d = 0; d < ssTotal; d++) {
      if (!ssAlive[d]) continue;
      bool bottom = true;
      for (int e = d + ssCols; e < ssTotal; e += ssCols) if (ssAlive[e]) bottom = false;
      if (!bottom) continue;
      float c = ssDX(d) + ssSW / 2.0;
      if (abs(c - centre) < abs(best - centre)) best = c;
    }
    if (best < 999) { want = best; ssAligned = abs(best - centre) <= (ssBig ? 1.5 : 1.0); }
  }
  float step = (flee != 0 ? 12 : 8) * dt;
  float move = want - centre;
  if (move > step) move = step;
  if (move < -step) move = -step;
  ssCX = ssHi(0, ssLo(ssGW - ssCW, ssCX + move));
  ssTarget = want;
}

void ssWorld(float dt, float drive) {
  if (ssState == 3 && ssNow - ssArriveAt > 0.05) {
    ssArriveAt = ssNow;
    ssFleetY++;
    if (ssFleetY >= ssFleetTop) ssState = 0;
  }
  if ((ssState == 1 && ssNow - ssStateAt > 1.4) || (ssState == 2 && ssNow - ssStateAt > 1.8)) ssNewWave(drive);
  if (!ssUOn && ssState == 0 && drive > 0.5 && ssNow > ssNextSaucer) {
    ssUOn = true;
    ssUDir = ssRand() < 0.5 ? -1 : 1;
    ssUX = ssUDir > 0 ? -ssSW : ssGW;
  }
  if (ssUOn) {
    ssUX += ssUDir * 7 * dt;
    if (ssUX < -ssSW - 1 || ssUX > ssGW + 1) ssUOn = false;
    ssNextSaucer = ssNow + 8 + ssRand() * 10;
  }
  ssShots(dt);
  ssBombs(dt, drive);
  ssCannon(dt);
  for (int p = 0; p < SS_MAXP; p++) {
    if (!ssPOn[p]) continue;
    if (ssNow - ssPBorn[p] > 0.5) { ssPOn[p] = 0; continue; }
    ssPX[p] += ssPVX[p] * dt;
    ssPY[p] += ssPVY[p] * dt;
    ssPVX[p] *= 0.9;
    ssPVY[p] *= 0.9;
  }
}

void ssUnit(int x, int y, int red, int green, int blue) {
  if (x < 0 || y < 0 || x >= ssGW || y >= ssGH) return;
  for (int py = y * ssK; py < (y + 1) * ssK && py < HEIGHT; py++)
    for (int px = x * ssK; px < (x + 1) * ssK && px < WIDTH; px++)
      leds[py * WIDTH + px] = CRGB(red, green, blue);
}

void ssDraw() {
  for (int i = 0; i < NUM_LEDS; i++) leds[i] = CRGB(0, 0, 0);
  for (int i = 0; i < SS_STARS; i++) {
    int glow = (int)(10 + 18 * (0.5 + 0.5 * sin(ssNow * 1.3 + ssStarPhase[i])));
    ssUnit(ssStarX[i], ssStarY[i], glow, glow, glow + 8);
  }
  for (int x = 0; x < ssGW; x++) ssUnit(x, ssGroundY, 0, 45, 22);
  for (int row = 0; row < ssShieldH; row++)
    for (int x = 0; x < ssGW; x++)
      if (ssShield[row * SS_MAXW + x]) ssUnit(x, ssShieldY + row, 0, 150, 90);
  // A landed fleet blinks white before the next wave.
  bool blink = ssState == 2 && ((int)((ssNow - ssStateAt) * 8) % 2) == 0;
  for (int d = 0; d < ssTotal; d++) {
    if (!ssAlive[d]) continue;
    int kind = ssKindOf(d);
    for (int ly = 0; ly < ssSH; ly++)
      for (int lx = 0; lx < ssSW; lx++)
        if (((ssRowMask(kind, ly) >> (ssSW - 1 - lx)) & 1) == 1) {
          if (blink) ssUnit(ssDX(d) + lx, ssDY(d) + ly, 255, 255, 255);
          else ssUnit(ssDX(d) + lx, ssDY(d) + ly, ssKindR[kind], ssKindG[kind], ssKindB[kind]);
        }
  }
  if (ssUOn) {
    int ux = (int)(ssUX);
    int flash = ((int)(ssNow * 6) % 2) == 0 ? 255 : 150;
    for (int lx = 0; lx < ssSW; lx++) {
      if (lx > 0 && lx < ssSW - 1) ssUnit(ux + lx, ssSaucerY, flash, 30, 40);
      if (ssBig && lx % 2 == 0) ssUnit(ux + lx, ssSaucerY + 1, flash, 30, 40);
      if (!ssBig) ssUnit(ux + lx, ssSaucerY, flash, 30, 40);
    }
  }
  if (ssCAlive) {
    int cx = (int)(ssCX + 0.5);
    bool hot = ssNow - ssMuzzleAt < 0.1;
    ssUnit(cx + (int)(ssCW / 2), ssCannonY, hot ? 255 : 60, 255, hot ? 220 : 90);
    for (int lx = 0; lx < ssCW; lx++) ssUnit(cx + lx, ssCannonY + 1, 60, 255, 90);
  }
  for (int s = 0; s < SS_MAXS; s++) {
    if (!ssSOn[s]) continue;
    ssUnit(ssSX[s], (int)(ssSY[s]), 255, 255, 230);
    if (ssBig) ssUnit(ssSX[s], (int)(ssSY[s]) + 1, 120, 120, 100);
  }
  for (int s = 0; s < SS_MAXB; s++) {
    if (!ssBOn[s]) continue;
    int wob = ((int)(ssBY[s] * 2) % 2);
    ssUnit(ssBX[s], (int)(ssBY[s]), 255, 70 + 80 * wob, 20);
    if (ssBig) ssUnit(ssBX[s], (int)(ssBY[s]) - 1, 120, 30, 10);
  }
  for (int p = 0; p < SS_MAXP; p++) {
    if (!ssPOn[p]) continue;
    float fade = 1 - (ssNow - ssPBorn[p]) / 0.5;
    ssUnit((int)(ssPX[p]), (int)(ssPY[p]), (int)(ssPR[p] * fade), (int)(ssPG[p] * fade), (int)(ssPB[p] * fade));
  }
}`

export const SKY_SIEGE_LOOP = `float ssDt = t - ssLastT;
ssLastT = t;
float ssDrive = constrain(b, 0.0, 1.0);
if (!ssReady) { ssSetup(ssDrive); ssReady = true; ssDt = 0; }
// A jump in time (a seek, a pause) moves the scene one ordinary frame.
if (ssDt < 0 || ssDt > 0.1) ssDt = 0.033;
ssNow += ssDt;
ssBeat(a, ssDrive);
ssWorld(ssDt, ssDrive);
ssDraw();`
