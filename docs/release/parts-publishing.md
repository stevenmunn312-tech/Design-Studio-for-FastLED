# Parts publishing

Status: host and keys set up, no parts published yet · Owner: release · Updated: 2026-11-29

How the online parts library is hosted, who holds its signing keys, and how a
part is published. The transport contract (envelope, index payload, key
rotation) is in [part packages](../design/part-packages.md); which parts may be
published is in the [downloadable parts plan](../plans/downloadable-parts.md).

## Which releases can download parts

1.0.0 to 1.0.4 shipped with no trusted key and no host
(`TRUSTED_KEYS = []`, `PARTS_BASE_URL = ''`), with no runtime way to set
either, so they can never download a part. The first release that can is the
one after 1.0.4. The manifest format, envelope and client are unchanged since
1.0.0, so from that release on every 1.x reads the same library.

## Host

- **Bucket:** Cloudflare R2 `design-studio-parts`, on the same Cloudflare
  account as the website.
- **Public URL:** `https://parts.designstudioforfastled.com/`, a custom domain on
  the bucket. The app's `PARTS_BASE_URL` (`src/build/parts/remote/trustedKeys.ts`)
  points here.
- **CORS:** `GET` and `HEAD` from any origin, max age 86,400 s. The data is
  public and signed, so the origin is not a trust boundary.
- **Layout:** `index.json`, `packages/<partId>@<revision>.json` and
  `renders/<partId>@<revision>.webp`, exactly as `sign.mjs index` writes them.
- **Cost:** inside R2's free tier (10 GB stored, 10 million reads a month, no
  egress fees). The Cloudflare cache in front of the custom domain takes most
  repeat reads.

## Signing keys

| Key id | Role | Private key |
| --- | --- | --- |
| `dsf-parts-1` | Signs every index and package | `C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem`, plus a copy in the password manager |
| `dsf-parts-2` | Cold backup; signs only to recover from losing `dsf-parts-1` | `dsf-parts-2-backup.pem` in the password manager and on offline storage, apart from the primary |

The app trusts both public keys. Neither private key is ever committed, copied
into the repository (`sign.mjs keygen` refuses any repository path outside
`tmp/`), or given to an agent to read.

**If `dsf-parts-1` is lost or leaked:** generate a successor
(`sign.mjs keygen`), then publish an index signed by `dsf-parts-2` and the
successor that announces the successor and retires `dsf-parts-1`:

```powershell
node scripts/parts/sign.mjs index <manifests-dir> --out-dir <dir> --key <backup.pem> --key-id dsf-parts-2 --key <new.pem> --key-id <new-id> --announce-add <new-id>=<publicKey> --announce-retire dsf-parts-1
```

Apps learn the change on their next index fetch. Add the successor to
`TRUSTED_KEYS` in the next release so fresh installs trust it from the start.

## Publish a part

Only manifests at `reviewed` or `bench` verification are published.

1. Gather every published manifest (with its `.webp` beside it) and a copy of
   `src/build/parts/overlays/categories.json` in one folder. Republishing
   rebuilds the whole index, so the folder holds every part, not just the new one.
2. Build and sign the site:

   ```powershell
   node scripts/parts/sign.mjs index <manifests-dir> --out-dir tmp/parts-site --key "C:\Users\User\Documents\Design Studio signing keys\dsf-parts-1.pem" --key-id dsf-parts-1
   ```

3. Upload packages and renders first, then the index, so the index never names
   a file that is not there yet. Run the uploads from the website checkout,
   which has wrangler. Package and render names carry the revision, so they are
   immutable:

   ```powershell
   npx wrangler r2 object put design-studio-parts/packages/<partId>@<revision>.json --file <path> --content-type application/json --cache-control "public, max-age=31536000, immutable" --remote
   ```

   ```powershell
   npx wrangler r2 object put design-studio-parts/renders/<partId>@<revision>.webp --file <path> --content-type image/webp --cache-control "public, max-age=31536000, immutable" --remote
   ```

   ```powershell
   npx wrangler r2 object put design-studio-parts/index.json --file tmp/parts-site/index.json --content-type application/json --cache-control "public, max-age=300" --remote
   ```

4. Check that `https://parts.designstudioforfastled.com/index.json` serves the
   new index, and that the part shows under **Online parts library** in the
   Hardware shelf search.

The live index on 2026-11-29 is signed by `dsf-parts-1` and carries the
category tree but no parts.
