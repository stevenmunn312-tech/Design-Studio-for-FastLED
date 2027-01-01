# macOS signing and notarization

The macOS app is signed with a Developer ID certificate and notarized by Apple
on the GitHub runners that build it. No Mac is needed to set it up. Until the
secrets below exist, the build signs the bundle ad hoc and Gatekeeper blocks
the first open.

**Status:** the build and workflow support is in place. No signed build has
run yet, so everything under [How the build signs](#how-the-build-signs) is
unproven on a runner. The Apple Developer Program enrolment, deferred on
2026-12-10 for its cost, was brought forward and paid on 2026-12-17; the
setup below starts once Apple approves it. 1.2.0 and 1.3.0 ship without a
signed build; the release after 1.3.0 waits for one.

## One-time setup

Done by the Apple account holder, from any computer. Git for Windows includes
OpenSSL; run the `openssl` commands in Git Bash, in a private folder outside
the repository. Never commit these files or paste their contents anywhere but
the GitHub secrets page.

1. **Enrol in the Apple Developer Program** at
   <https://developer.apple.com/programs/enroll/> (the Apple Account needs two-factor
   sign-in). The yearly fee is charged in local currency: US$99 in the United
   States, $149 at the checkout here in December 2026. An individual enrolment shows the
   account holder's legal name to users as the app's developer. Approval can
   take a few days.
2. **Make a private key and a certificate request:**

   ```bash
   openssl genrsa -out developer-id.key 2048
   openssl req -new -key developer-id.key -out developer-id.csr \
     -subj "/CN=Developer ID/emailAddress=YOUR_APPLE_ACCOUNT_EMAIL"
   ```

3. **Create the certificate.** At <https://developer.apple.com/account>, open
   Certificates, IDs & Profiles > Certificates > **+**, choose **Developer ID
   Application** (not *Installer*), the **G2 Sub-CA** profile, upload
   `developer-id.csr` and download the `.cer` file.
4. **Pack the certificate and key as a `.p12`,** choosing a password when
   asked:

   ```bash
   openssl x509 -inform DER -in developerID_application.cer -out developer-id.pem
   openssl pkcs12 -export -legacy -inkey developer-id.key -in developer-id.pem \
     -out developer-id.p12
   ```

   `-legacy` matters: macOS cannot import the encryption OpenSSL 3 uses by
   default. OpenSSL 1.1 has no such option and needs none.
5. **Create the notarization key.** At <https://appstoreconnect.apple.com>,
   open Users and Access > Integrations > App Store Connect API > Team Keys,
   and generate a key with the **Developer** role. Download the `.p8` file (it
   is offered once) and note the **Key ID** and the **Issuer ID**.
6. **Add the repository secrets** under Settings > Secrets and variables >
   Actions > Secrets:

   | Secret | Value |
   | --- | --- |
   | `MACOS_CERT_P12_BASE64` | `developer-id.p12`, base64 |
   | `MACOS_CERT_PASSWORD` | the `.p12` password |
   | `APPLE_API_KEY_P8_BASE64` | the `.p8` file, base64 |
   | `APPLE_API_KEY_ID` | the Key ID |
   | `APPLE_API_ISSUER_ID` | the Issuer ID |

   In PowerShell, this copies a file's base64 to the clipboard:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("developer-id.p12")) | Set-Clipboard
   ```

7. **Keep `developer-id.key`, the `.p12` and the `.p8` somewhere safe and
   offline.** Apple limits how many Developer ID certificates an account can
   create, and anyone holding these files can sign software as you.
8. **Run Desktop Packages by hand** with `macos-only` and read the
   [checks](#checking-a-signed-build). Once a signed build passes, set the
   repository variable `MACOS_SIGNING_REQUIRED` to `true`, so a release can
   never fall back to an ad hoc signature unnoticed.

A Developer ID certificate lasts five years. Apps signed before it expires
keep working; renewing means repeating steps 2 to 4 and replacing the two
certificate secrets.

## How the build signs

`.github/actions/macos-signing` loads the certificate into a temporary
keychain and writes the key to a temporary file, then sets the environment
`desktop/build.py` reads:

| Variable | Meaning |
| --- | --- |
| `FLS_MACOS_SIGN_IDENTITY` | the certificate's hash; unset means ad hoc |
| `FLS_MACOS_NOTARY_KEY`, `FLS_MACOS_NOTARY_KEY_ID`, `FLS_MACOS_NOTARY_ISSUER` | the App Store Connect key; all unset means no notarization |

With an identity set, the packager:

1. passes it to both PyInstaller builds, which sign every library they collect
   with the hardened runtime. For the one-file `esptool` this is the only
   chance: its libraries are packed inside the executable and unpacked when it
   runs, and library validation wants the launcher's team on each;
2. signs `fbuild`, `fbuild-daemon` and `esptool`, then the bundle, with the
   hardened runtime, a secure timestamp and
   `desktop/assets/entitlements.plist`. The bundle is signed without `--deep`,
   so the libraries keep PyInstaller's signatures;
3. runs the launch smoke tests on the signed app, so a hardened-runtime fault
   fails the build;
4. uploads a throwaway ZIP with `xcrun notarytool submit --wait`, prints
   Apple's log, and stops unless the answer is `Accepted`;
5. staples the ticket to the `.app`, then runs `stapler validate` and
   `spctl --assess`;
6. makes the download ZIP from the stapled bundle, so its checksum and
   provenance attestation cover what people open.

One secret set without the others fails the signing step; it never falls back
to ad hoc. Local builds have no identity and are unchanged.

## Checking a signed build

In the Desktop Packages log, for both `macos-arm64` and `macos-x86_64`:

- `codesign --verify --deep --strict` passes;
- notarytool's answer is `Accepted`, and its log lists no issues;
- `stapler validate` reports that the validate action worked;
- `spctl` reports `accepted` and `source=Notarized Developer ID`.

`macos-app-test.yml` signs the same way and also puts a copy carrying the
download quarantine mark to Gatekeeper. Neither replaces a person opening the
downloaded ZIP on a real Mac: the
[clean-machine smoke test](clean-machine-smoke-test.md#macos-and-linux) still
decides whether macOS leaves experimental.

## Known unknowns

- **Entitlements.** `allow-unsigned-executable-memory` is the one exception
  granted, as a precaution for Python's libffi; remove it if a signed build
  passes without it. Add another only for a fault a signed build shows.
- **The wheel's `fbuild` tools and the one-file `esptool`** have never run
  under the hardened runtime. They are the likeliest notarization findings.
- **Privacy grants** a user gave an ad hoc build may be asked for again once
  the signature changes.
