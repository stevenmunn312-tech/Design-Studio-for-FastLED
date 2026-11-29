// Vitest setup for every test file.
//
// The app ships pointed at the live parts host, so a test that renders the
// Hardware shelf or loads a project could fetch from it. Tests never reach the
// network: here the parts library sees no host and stays dormant. A test that
// needs a host passes its own `baseUrl` (a local server or a fake fetch), and
// one that checks the shipped value reads it with `vi.importActual`.

import { vi } from 'vitest'

vi.mock('../build/parts/remote/trustedKeys', async (importActual) => ({
  ...(await importActual<typeof import('../build/parts/remote/trustedKeys')>()),
  PARTS_BASE_URL: '',
}))
