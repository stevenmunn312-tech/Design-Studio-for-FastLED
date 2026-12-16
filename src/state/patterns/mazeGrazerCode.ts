// Maze Grazer: the Code node C++ for an audio pattern in the maze-chase genre.
// A grazer runs a fresh random maze eating dots, chased by hunters; a power
// pellet turns the chase round for a few seconds. The walls and dots glow on
// the beat, and the music's tempo sets the pace. Every maze is generated, and
// the grazer and hunters are this pattern's own block shapes. The pattern
// graph (bundledAudioPack.ts) wires a beat hit into A and the drive into B.
//
// The same text compiles into the sketch and runs in the preview's Code
// sandbox, so it keeps to the C++ the sandbox translates (docs/design/code-node.md):
// parallel arrays rather than structs, no reference parameters, explicit (int)
// casts on integer division, float-only min and max, and an `mg` prefix on
// every name so nothing collides with the sketch.

export const MAZE_GRAZER_GLOBAL = `// Maze Grazer: a grazer clears a maze of dots while hunters give chase.
// A = beat hit (0..1). B = drive (0..1): more hunters, a quicker chase.
#define MG_MAXR 400
#define MG_MAXH 4
#define MG_MAXP 64

// Layout in pixels: rooms mgC wide, walls mgWl wide, a room every mgP.
int mgC = 2;
int mgWl = 1;
int mgP = 3;
int mgRW = 10;
int mgRH = 10;
int mgN = 100;
int mgOX = 0;
int mgOY = 0;
bool mgReady = false;
float mgLastT = 0;
float mgNow = 0;
float mgDriveNow = 0.5;

uint8_t mgOpenR[MG_MAXR];
uint8_t mgOpenD[MG_MAXR];
// 0 empty, 1 dot, 2 power pellet.
uint8_t mgDot[MG_MAXR];
int mgDotsLeft = 0;
int mgHome = 0;
int mgStart = 0;

int mgDist[MG_MAXR];
int mgGD[MG_MAXR];
int mgGF[MG_MAXR];
int mgQ[MG_MAXR];
float mgHT[MG_MAXR];

// 0 playing, 1 caught, 2 maze cleared.
int mgState = 0;
float mgStateAt = 0;
float mgLevelAt = 0;
float mgPowerUntil = -1;

int mgGFrom = 0;
int mgGTo = 0;
float mgGP = 0;
float mgAteAt = -10;

// Hunter state: 0 waiting at home, 1 roaming, 2 eaten (back home at mgHRelease).
int mgCount = 2;
int mgHState[MG_MAXH];
int mgHFrom[MG_MAXH];
int mgHTo[MG_MAXH];
float mgHP[MG_MAXH];
int mgHScared[MG_MAXH];
float mgHRelease[MG_MAXH];
int mgHR[MG_MAXH] = {255, 40, 170, 60};
int mgHG[MG_MAXH] = {30, 230, 70, 150};
int mgHB[MG_MAXH] = {60, 80, 255, 255};

int mgPOn[MG_MAXP];
float mgPX[MG_MAXP];
float mgPY[MG_MAXP];
float mgPVX[MG_MAXP];
float mgPVY[MG_MAXP];
float mgPBorn[MG_MAXP];
int mgPR[MG_MAXP];
int mgPG[MG_MAXP];
int mgPB[MG_MAXP];

// Beat: an onset when A jumps, re-armed once it falls back.
bool mgArmed = true;
float mgBeatAt = -10;
float mgRealBeatAt = -10;
float mgBeatGap = 0.6;

int mgLevels = 0;
int mgCaught = 0;
int mgEaten = 0;

float mgLo(float x, float y) { return x < y ? x : y; }
float mgHi(float x, float y) { return x > y ? x : y; }
float mgRand() { return random(10000) / 10000.0; }

// The room through an open wall, or -1.
int mgNext(int r, int dir) {
  int x = r % mgRW;
  int y = (int)(r / mgRW);
  if (dir == 0) return (x + 1 < mgRW && mgOpenR[r]) ? r + 1 : -1;
  if (dir == 1) return (y + 1 < mgRH && mgOpenD[r]) ? r + mgRW : -1;
  if (dir == 2) return (x > 0 && mgOpenR[r - 1]) ? r - 1 : -1;
  return (y > 0 && mgOpenD[r - mgRW]) ? r - mgRW : -1;
}

// The neighbouring room whatever the walls, or -1 off the grid.
int mgAdj(int r, int dir) {
  int x = r % mgRW;
  int y = (int)(r / mgRW);
  if (dir == 0) return x + 1 < mgRW ? r + 1 : -1;
  if (dir == 1) return y + 1 < mgRH ? r + mgRW : -1;
  if (dir == 2) return x > 0 ? r - 1 : -1;
  return y > 0 ? r - mgRW : -1;
}

void mgOpen(int r, int dir) {
  if (mgAdj(r, dir) < 0) return;
  if (dir == 0) mgOpenR[r] = 1;
  else if (dir == 1) mgOpenD[r] = 1;
  else if (dir == 2) mgOpenR[r - 1] = 1;
  else mgOpenD[r - mgRW] = 1;
}

int mgExits(int r) {
  int n = 0;
  for (int d = 0; d < 4; d++) if (mgNext(r, d) >= 0) n++;
  return n;
}

void mgBfs(int src) {
  for (int r = 0; r < mgN; r++) mgDist[r] = -1;
  int head = 0;
  int tail = 0;
  mgQ[tail++] = src;
  mgDist[src] = 0;
  while (head < tail) {
    int r = mgQ[head++];
    for (int d = 0; d < 4; d++) {
      int s = mgNext(r, d);
      if (s < 0 || mgDist[s] >= 0) continue;
      mgDist[s] = mgDist[r] + 1;
      mgQ[tail++] = s;
    }
  }
}

void mgBurst(float x, float y, int red, int green, int blue, int count) {
  for (int i = 0; i < count; i++) {
    int slot = -1;
    for (int p = 0; p < MG_MAXP; p++) if (!mgPOn[p]) { slot = p; break; }
    if (slot < 0) return;
    float ang = mgRand() * 6.2832;
    float spd = (3 + mgRand() * 9) * mgP / 3.0;
    mgPOn[slot] = 1;
    mgPX[slot] = x;
    mgPY[slot] = y;
    mgPVX[slot] = cos(ang) * spd;
    mgPVY[slot] = sin(ang) * spd;
    mgPBorn[slot] = mgNow;
    mgPR[slot] = red;
    mgPG[slot] = green;
    mgPB[slot] = blue;
  }
}

// A fresh maze: a random depth-first spanning tree, every dead end knocked
// through and a few loops added, so there is always a way round a hunter.
void mgBuildMaze() {
  for (int r = 0; r < mgN; r++) { mgOpenR[r] = 0; mgOpenD[r] = 0; mgDist[r] = 0; }
  int top = 0;
  int first = (int)(mgRand() * mgN);
  mgQ[top++] = first;
  mgDist[first] = 1;
  while (top > 0) {
    int r = mgQ[top - 1];
    int opts[4];
    int n = 0;
    for (int d = 0; d < 4; d++) {
      int s = mgAdj(r, d);
      if (s >= 0 && !mgDist[s]) opts[n++] = d;
    }
    if (n == 0) { top--; continue; }
    int d = opts[(int)(mgRand() * n)];
    mgOpen(r, d);
    int s = mgAdj(r, d);
    mgDist[s] = 1;
    mgQ[top++] = s;
  }
  for (int r = 0; r < mgN; r++) {
    if (mgExits(r) > 1) continue;
    int opts[4];
    int n = 0;
    for (int d = 0; d < 4; d++) if (mgAdj(r, d) >= 0 && mgNext(r, d) < 0) opts[n++] = d;
    if (n > 0) mgOpen(r, opts[(int)(mgRand() * n)]);
  }
  for (int k = 0; k < (int)(mgN / 12); k++) mgOpen((int)(mgRand() * mgN), (int)(mgRand() * 2));
  // An open square of four rooms in the middle is the hunters' home.
  int hx = (int)((mgRW - 1) / 2);
  int hy = (int)((mgRH - 1) / 2);
  mgHome = hy * mgRW + hx;
  mgOpen(mgHome, 0);
  mgOpen(mgHome, 1);
  mgOpen(mgHome + 1, 1);
  mgOpen(mgHome + mgRW, 0);
  mgStart = (mgRH - 1) * mgRW + (int)(mgRW / 2);
  mgDotsLeft = 0;
  for (int r = 0; r < mgN; r++) {
    bool home = r == mgHome || r == mgHome + 1 || r == mgHome + mgRW || r == mgHome + mgRW + 1;
    mgDot[r] = (home || r == mgStart) ? 0 : 1;
  }
  mgDot[0] = 2;
  mgDot[mgRW - 1] = 2;
  mgDot[mgN - mgRW] = 2;
  mgDot[mgN - 1] = 2;
  for (int r = 0; r < mgN; r++) if (mgDot[r]) mgDotsLeft++;
}

int mgWanted(float drive) {
  int n = 2 + (int)(drive * 2.5);
  if (mgN < 64) n = min(n, 3);
  return min(MG_MAXH, n);
}

// Grazer to the start, hunters home and let out one by one.
void mgReset(float drive) {
  mgGFrom = mgStart;
  mgGTo = mgStart;
  mgGP = 0;
  mgPowerUntil = -1;
  mgCount = mgWanted(drive);
  for (int h = 0; h < MG_MAXH; h++) {
    mgHState[h] = 0;
    mgHFrom[h] = mgHome;
    mgHTo[h] = mgHome;
    mgHP[h] = 0;
    mgHScared[h] = 0;
    mgHRelease[h] = mgNow + 1 + 2.0 * h;
  }
  mgState = 0;
}

void mgNewLevel(float drive) {
  mgBuildMaze();
  mgLevelAt = mgNow;
  mgReset(drive);
}

void mgSetup(float drive) {
  if (min(WIDTH, HEIGHT) >= 24) {
    int s = max(1, (int)(min(WIDTH, HEIGHT) / 32));
    mgC = 2 * s;
    mgWl = s;
  } else {
    mgC = 1;
    mgWl = 1;
  }
  mgP = mgC + mgWl;
  mgRW = max(2, (int)((WIDTH - mgWl) / mgP));
  mgRH = max(2, (int)((HEIGHT - mgWl) / mgP));
  while (mgRW * mgRH > MG_MAXR) {
    if (mgRW > mgRH) mgRW--;
    else mgRH--;
  }
  mgN = mgRW * mgRH;
  mgOX = (int)((WIDTH - (mgRW * mgP + mgWl)) / 2);
  mgOY = (int)((HEIGHT - (mgRH * mgP + mgWl)) / 2);
  for (int p = 0; p < MG_MAXP; p++) mgPOn[p] = 0;
  mgNewLevel(drive);
}

// Seconds per room: two rooms a beat, quicker as the music drives harder.
float mgStepG() {
  float base = mgNow - mgRealBeatAt < 2 ? mgLo(0.42, mgHi(0.16, mgBeatGap / 2)) : 0.3;
  return base * (1.1 - 0.25 * mgDriveNow);
}

float mgStepH(int scared) {
  return mgStepG() * (scared ? 1.7 : 1.3 - 0.25 * mgDriveNow);
}

float mgRoomX(int from, int to, float p) { return (from % mgRW) + ((to % mgRW) - (from % mgRW)) * p; }
float mgRoomY(int from, int to, float p) { return (int)(from / mgRW) + ((int)(to / mgRW) - (int)(from / mgRW)) * p; }

// For each room, the soonest any hunter could be there.
void mgDanger() {
  float th = mgStepH(0);
  float powerLeft = mgHi(0, mgPowerUntil - mgNow);
  for (int r = 0; r < mgN; r++) mgHT[r] = 1000;
  for (int h = 0; h < MG_MAXH; h++) {
    int src = mgHome;
    float lead = 0;
    if (mgHState[h] == 1) {
      src = mgHTo[h];
      lead = (1 - mgHP[h]) * th;
    } else if (h < mgCount) {
      lead = mgHi(0, mgHRelease[h] - mgNow);
    } else continue;
    mgBfs(src);
    for (int r = 0; r < mgN; r++) {
      if (mgDist[r] < 0) continue;
      float when = lead + mgDist[r] * th;
      if (mgHState[h] == 1 && mgHScared[h]) when = mgHi(when, powerLeft);
      if (when < mgHT[r]) mgHT[r] = when;
    }
  }
}

// A hunter coming down the corridor from room s towards room r.
bool mgHeadOn(int r, int s) {
  for (int h = 0; h < MG_MAXH; h++)
    if (mgHState[h] == 1 && !mgHScared[h] && mgHFrom[h] == s && mgHTo[h] == r) return true;
  return false;
}

bool mgScaredIn(int r) {
  for (int h = 0; h < MG_MAXH; h++)
    if (mgHState[h] == 1 && mgHScared[h] && (mgHTo[h] == r || mgHFrom[h] == r)) return true;
  return false;
}

// The grazer's next room: the nearest dot it can reach before any hunter,
// a power pellet when a hunter is close, a fleeing hunter while powered,
// or else the way that keeps the hunters furthest off.
int mgGrazerNext() {
  int here = mgGTo;
  float tg = mgStepG();
  mgDanger();
  for (int r = 0; r < mgN; r++) mgGD[r] = -1;
  int head = 0;
  int tail = 0;
  mgQ[tail++] = here;
  mgGD[here] = 0;
  mgGF[here] = -1;
  int rot = (int)(mgRand() * 4);
  int dotAt = -1;
  int pelletAt = -1;
  int preyAt = -1;
  float margin = 0.5 * tg + 0.12;
  float powerLeft = mgPowerUntil - mgNow;
  while (head < tail) {
    int r = mgQ[head++];
    if (r != here) {
      if (dotAt < 0 && mgDot[r] == 1) dotAt = r;
      if (pelletAt < 0 && mgDot[r] == 2) pelletAt = r;
      if (preyAt < 0 && powerLeft > 0 && mgGD[r] * tg < powerLeft - 0.6 && mgScaredIn(r)) preyAt = r;
    }
    for (int k = 0; k < 4; k++) {
      int s = mgNext(r, (k + rot) % 4);
      if (s < 0 || mgGD[s] >= 0) continue;
      if ((mgGD[r] + 1) * tg + margin >= mgHT[s]) continue;
      if (r == here && mgHeadOn(here, s)) continue;
      mgGD[s] = mgGD[r] + 1;
      mgGF[s] = r;
      mgQ[tail++] = s;
    }
  }
  float nearest = mgHT[here];
  for (int d = 0; d < 4; d++) {
    int s = mgNext(here, d);
    if (s >= 0) nearest = mgLo(nearest, mgHT[s]);
  }
  bool pressed = nearest < 4 * tg;
  int target = -1;
  if (preyAt >= 0) target = preyAt;
  else if (pressed && pelletAt >= 0 && mgGD[pelletAt] <= 10) target = pelletAt;
  else if (dotAt >= 0) target = dotAt;
  else if (pelletAt >= 0) target = pelletAt;
  if (target >= 0) {
    int s = target;
    while (mgGF[s] != here) s = mgGF[s];
    return s;
  }
  // No dot is safe to reach: edge towards the nearest one while the next room
  // stays clear, else dodge towards the room the hunters reach last.
  mgBfs(here);
  int nearDot = -1;
  for (int r = 0; r < mgN; r++)
    if (mgDot[r] && mgDist[r] > 0 && (nearDot < 0 || mgDist[r] < mgDist[nearDot])) nearDot = r;
  if (nearDot >= 0) {
    int s = nearDot;
    while (mgDist[s] > 1) {
      for (int d = 0; d < 4; d++) {
        int u = mgNext(s, d);
        if (u >= 0 && mgDist[u] == mgDist[s] - 1) { s = u; break; }
      }
    }
    if (mgHT[s] > 1.5 * tg + margin && !mgHeadOn(here, s)) return s;
  }
  int best = here;
  float bestTime = mgHT[here];
  for (int d = 0; d < 4; d++) {
    int s = mgNext(here, d);
    if (s < 0 || mgHeadOn(here, s)) continue;
    float score = mgHT[s] + mgRand() * 0.05;
    if (score > bestTime) { bestTime = score; best = s; }
  }
  return best;
}

// A hunter's next room. Hunters never turn back, and each hunts its own way:
// one runs the grazer down, one cuts in ahead of it, one closes in only from
// afar, one wanders. Every so often they all ease off to their corners.
int mgHunterNext(int h) {
  int here = mgHTo[h];
  int back = mgHFrom[h];
  int opts[4];
  int n = 0;
  for (int d = 0; d < 4; d++) {
    int s = mgNext(here, d);
    if (s >= 0 && s != back) opts[n++] = s;
  }
  if (n == 0) return back != here ? back : here;
  int gx = mgGTo % mgRW;
  int gy = (int)(mgGTo / mgRW);
  int hx = here % mgRW;
  int hy = (int)(here / mgRW);
  if (mgHScared[h]) {
    int best = opts[0];
    float far = -1;
    for (int i = 0; i < n; i++) {
      float dx = opts[i] % mgRW - gx;
      float dy = (int)(opts[i] / mgRW) - gy;
      float score = dx * dx + dy * dy + mgRand() * 3;
      if (score > far) { far = score; best = opts[i]; }
    }
    return best;
  }
  float cycle = mgNow - mgLevelAt;
  cycle -= 24 * (int)(cycle / 24);
  float tx = gx;
  float ty = gy;
  bool chase = false;
  int kind = h % 4;
  float cornerX = (kind % 2) ? mgRW - 1 : 0;
  float cornerY = kind < 2 ? 0 : mgRH - 1;
  if (h >= mgCount) {
    tx = mgHome % mgRW;
    ty = (int)(mgHome / mgRW);
  } else if (cycle > 18) {
    tx = cornerX;
    ty = cornerY;
  } else if (kind == 0) {
    chase = true;
  } else if (kind == 1) {
    tx = gx + 3 * ((mgGTo % mgRW) - (mgGFrom % mgRW));
    ty = gy + 3 * ((int)(mgGTo / mgRW) - (int)(mgGFrom / mgRW));
  } else if (kind == 2) {
    float dx = hx - gx;
    float dy = hy - gy;
    if (dx * dx + dy * dy > 25) chase = true;
    else { tx = cornerX; ty = cornerY; }
  } else {
    if (mgRand() < 0.4) return opts[(int)(mgRand() * n)];
    chase = true;
  }
  int best = opts[0];
  float score = 100000;
  if (chase) mgBfs(mgGTo);
  for (int i = 0; i < n; i++) {
    float value = 0;
    if (chase) value = mgDist[opts[i]] + mgRand() * 0.5;
    else {
      float dx = opts[i] % mgRW - tx;
      float dy = (int)(opts[i] / mgRW) - ty;
      value = dx * dx + dy * dy + mgRand() * 0.3;
    }
    if (value < score) { score = value; best = opts[i]; }
  }
  return best;
}

void mgEat(int r) {
  if (mgDot[r] == 0) return;
  float px = mgOX + mgWl + (r % mgRW) * mgP + mgC / 2.0;
  float py = mgOY + mgWl + (int)(r / mgRW) * mgP + mgC / 2.0;
  if (mgDot[r] == 2) {
    mgPowerUntil = mgNow + 5;
    for (int h = 0; h < MG_MAXH; h++) {
      if (mgHState[h] != 1) continue;
      // Scared hunters turn straight round.
      if (!mgHScared[h] && mgHFrom[h] != mgHTo[h]) {
        int swap = mgHFrom[h];
        mgHFrom[h] = mgHTo[h];
        mgHTo[h] = swap;
        mgHP[h] = 1 - mgHP[h];
      }
      mgHScared[h] = 1;
    }
    mgBurst(px, py, 255, 230, 200, 10);
  } else {
    mgAteAt = mgNow;
  }
  mgDot[r] = 0;
  mgDotsLeft--;
  if (mgDotsLeft == 0) { mgState = 2; mgStateAt = mgNow; mgLevels++; }
}

void mgMove(float dt) {
  float tg = mgStepG();
  if (mgGFrom == mgGTo) {
    int next = mgGrazerNext();
    if (next != mgGTo) { mgGTo = next; mgGP = 0; }
  } else {
    mgGP += dt / tg;
    if (mgGP >= 1) {
      mgGP -= 1;
      mgGFrom = mgGTo;
      mgEat(mgGTo);
      if (mgState != 0) return;
      int next = mgGrazerNext();
      mgGTo = next;
      if (next == mgGFrom) mgGP = 0;
    }
  }
  if (mgNow > mgPowerUntil) for (int h = 0; h < MG_MAXH; h++) mgHScared[h] = 0;
  for (int h = 0; h < MG_MAXH; h++) {
    if (mgHState[h] != 1) {
      if (h < mgCount && mgNow >= mgHRelease[h]) {
        mgHState[h] = 1;
        mgHScared[h] = 0;
        mgHFrom[h] = mgHome;
        mgHTo[h] = mgHome;
        mgHP[h] = 1;
      }
      continue;
    }
    mgHP[h] += dt / mgStepH(mgHScared[h]);
    if (mgHP[h] < 1) continue;
    mgHP[h] -= 1;
    int here = mgHTo[h];
    if (h >= mgCount && here == mgHome) { mgHState[h] = 0; continue; }
    int next = mgHunterNext(h);
    mgHFrom[h] = here;
    mgHTo[h] = next;
    if (next == here) mgHP[h] = 0;
  }
}

void mgCollide() {
  float gx = mgRoomX(mgGFrom, mgGTo, mgGP);
  float gy = mgRoomY(mgGFrom, mgGTo, mgGP);
  for (int h = 0; h < MG_MAXH; h++) {
    if (mgHState[h] != 1) continue;
    float dx = mgRoomX(mgHFrom[h], mgHTo[h], mgHP[h]) - gx;
    float dy = mgRoomY(mgHFrom[h], mgHTo[h], mgHP[h]) - gy;
    if (dx * dx + dy * dy > 0.36) continue;
    float px = mgOX + mgWl + (gx + dx) * mgP + mgC / 2.0;
    float py = mgOY + mgWl + (gy + dy) * mgP + mgC / 2.0;
    if (mgHScared[h]) {
      mgHState[h] = 2;
      mgHScared[h] = 0;
      mgHRelease[h] = mgNow + 3;
      mgEaten++;
      mgBurst(px, py, mgHR[h], mgHG[h], mgHB[h], 12);
    } else {
      mgState = 1;
      mgStateAt = mgNow;
      mgCaught++;
      mgBurst(px, py, 255, 180, 0, 18);
      mgBurst(px, py, 255, 255, 220, 8);
      return;
    }
  }
}

void mgBeat(float hit) {
  if (mgArmed && hit > 0.32 && mgNow - mgBeatAt > 0.2) {
    mgArmed = false;
    float gap = mgNow - mgRealBeatAt;
    if (gap > 0.25 && gap < 1.5) mgBeatGap = mgBeatGap * 0.7 + gap * 0.3;
    mgRealBeatAt = mgNow;
    mgBeatAt = mgNow;
  }
  if (hit < 0.15) mgArmed = true;
}

void mgWorld(float dt, float drive) {
  mgDriveNow = drive;
  if (mgState == 0) {
    int want = mgWanted(drive);
    // More hunters join as the music builds; spares head home as it eases.
    for (int h = mgCount; h < want; h++) if (mgHState[h] == 0) mgHRelease[h] = mgNow + 0.5 * (h - mgCount + 1);
    mgCount = want;
    mgMove(dt);
    if (mgState == 0) mgCollide();
  } else if (mgState == 1 && mgNow - mgStateAt > 1.6) {
    mgReset(drive);
  } else if (mgState == 2 && mgNow - mgStateAt > 1.8) {
    mgNewLevel(drive);
  }
  for (int p = 0; p < MG_MAXP; p++) {
    if (!mgPOn[p]) continue;
    if (mgNow - mgPBorn[p] > 0.6) { mgPOn[p] = 0; continue; }
    mgPX[p] += mgPVX[p] * dt;
    mgPY[p] += mgPVY[p] * dt;
    mgPVX[p] *= 0.9;
    mgPVY[p] *= 0.9;
  }
}

void mgPixel(int x, int y, int red, int green, int blue) {
  if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT) return;
  leds[y * WIDTH + x] = CRGB(red, green, blue);
}

void mgFill(int x, int y, int w, int h, int red, int green, int blue) {
  for (int py = y; py < y + h; py++)
    for (int px = x; px < x + w; px++) mgPixel(px, py, red, green, blue);
}

// A grazer is a solid block with its corners rounded off; a hunter is a hollow frame.
void mgSprite(float fx, float fy, bool hollow, int red, int green, int blue) {
  int x0 = (int)(mgOX + mgWl + fx * mgP + 0.5);
  int y0 = (int)(mgOY + mgWl + fy * mgP + 0.5);
  for (int y = 0; y < mgC; y++)
    for (int x = 0; x < mgC; x++) {
      bool edge = x == 0 || y == 0 || x == mgC - 1 || y == mgC - 1;
      bool corner = (x == 0 || x == mgC - 1) && (y == 0 || y == mgC - 1);
      if (mgC >= 4 && !hollow && corner) continue;
      if (mgC >= 4 && hollow && !edge) continue;
      mgPixel(x0 + x, y0 + y, red, green, blue);
    }
}

void mgDraw() {
  for (int i = 0; i < NUM_LEDS; i++) leds[i] = CRGB(0, 0, 0);
  float glow = mgHi(0, 1 - (mgNow - mgBeatAt) / 0.3);
  int wr = (int)(30 + 72 * glow);
  int wg = (int)(14 + 46 * glow);
  int wb = (int)(105 + 150 * glow);
  if (mgState == 2 && ((int)((mgNow - mgStateAt) * 6) % 2) == 0) { wr = 220; wg = 220; wb = 255; }
  mgFill(mgOX, mgOY, mgRW * mgP + mgWl, mgRH * mgP + mgWl, wr, wg, wb);
  for (int r = 0; r < mgN; r++) {
    int x = mgOX + mgWl + (r % mgRW) * mgP;
    int y = mgOY + mgWl + (int)(r / mgRW) * mgP;
    mgFill(x, y, mgC, mgC, 0, 0, 0);
    if (mgOpenR[r] && r % mgRW < mgRW - 1) mgFill(x + mgC, y, mgWl, mgC, 0, 0, 0);
    if (mgOpenD[r] && (int)(r / mgRW) < mgRH - 1) mgFill(x, y + mgC, mgC, mgWl, 0, 0, 0);
  }
  int dotSize = mgC <= 2 ? 1 : (int)(mgC / 2);
  int dotIn = (int)((mgC - dotSize) / 2);
  float dotDim = mgC == 1 ? 0.5 : 1.0;
  float pulse = 0.55 + 0.45 * mgHi(glow, 0.5 + 0.5 * sin(mgNow * 6));
  for (int r = 0; r < mgN; r++) {
    if (!mgDot[r]) continue;
    int x = mgOX + mgWl + (r % mgRW) * mgP;
    int y = mgOY + mgWl + (int)(r / mgRW) * mgP;
    if (mgDot[r] == 2) mgFill(x, y, mgC, mgC, (int)(255 * pulse), (int)(200 * pulse), (int)(230 * pulse));
    // One-pixel dots on a small panel are dimmer, so the grazer stands out.
    else mgFill(x + dotIn, y + dotIn, dotSize, dotSize, (int)((110 + 120 * glow) * dotDim), (int)((90 + 100 * glow) * dotDim), (int)((60 + 60 * glow) * dotDim));
  }
  float powerLeft = mgPowerUntil - mgNow;
  for (int h = 0; h < MG_MAXH; h++) {
    if (mgHState[h] != 1) continue;
    float fx = mgRoomX(mgHFrom[h], mgHTo[h], mgHP[h]);
    float fy = mgRoomY(mgHFrom[h], mgHTo[h], mgHP[h]);
    if (mgHScared[h]) {
      bool flash = powerLeft < 1.5 && ((int)(mgNow * 8) % 2) == 0;
      if (flash) mgSprite(fx, fy, true, 255, 255, 255);
      else mgSprite(fx, fy, true, 120, 130, 160);
    } else mgSprite(fx, fy, true, mgHR[h], mgHG[h], mgHB[h]);
  }
  if (mgState != 1) {
    float lift = mgHi(glow, mgHi(0, 1 - (mgNow - mgAteAt) / 0.12));
    mgSprite(mgRoomX(mgGFrom, mgGTo, mgGP), mgRoomY(mgGFrom, mgGTo, mgGP), false,
             255, (int)(170 + 85 * lift), (int)(160 * lift));
  }
  for (int p = 0; p < MG_MAXP; p++) {
    if (!mgPOn[p]) continue;
    float fade = 1 - (mgNow - mgPBorn[p]) / 0.6;
    mgPixel((int)(mgPX[p]), (int)(mgPY[p]), (int)(mgPR[p] * fade), (int)(mgPG[p] * fade), (int)(mgPB[p] * fade));
  }
}`

export const MAZE_GRAZER_LOOP = `float mgDt = t - mgLastT;
mgLastT = t;
float mgDrive = constrain(b, 0.0, 1.0);
if (!mgReady) { mgSetup(mgDrive); mgReady = true; mgDt = 0; }
// A jump in time (a seek, a pause) moves the scene one ordinary frame.
if (mgDt < 0 || mgDt > 0.1) mgDt = 0.033;
mgNow += mgDt;
mgBeat(a);
mgWorld(mgDt, mgDrive);
mgDraw();`
