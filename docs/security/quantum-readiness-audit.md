# Quantum Readiness Audit (RSA & Elliptic-Curve Cryptography)

This note records a repo-level review of the Greptile Radar "Quantum Readiness Audit (RSA & Elliptic-Curve Cryptography)" finding for Voyager. It is documentation only; no runtime code or release configuration was changed.

## Scope

- Repository: `voyager-browser/voyager`
- Reviewed on: 2026-12-11
- Reviewed sources: `package.json`, `package-lock.json`, Electron release metadata, and a targeted source scan for TLS/JWT/signing/IaC indicators.

## Findings reviewed

1. `package.json:153` (TLS key exchange / ECDH)
   - Audit text (untrusted context): Chromium bundled in Electron `^45.3.4` handles outbound browsing TLS; the repo does not show whether the resolved Chromium offers `X25519MLKEM768` by default. Confirm the version.

2. `package-lock.json` (elliptic-curve cryptography dependency exposure)
   - `@peculiar/webcrypto@1.7.2` (`node_modules/@peculiar/webcrypto`)
   - `pkijs@3.4.3` (`node_modules/pkijs`)
   - Audit text (untrusted context): Dependencies rely on elliptic-curve cryptography (ECDSA/ECDH/Ed25519/X25519/NIST P-curves/secp256k1). Triage determines whether the repository uses the curve directly and what action is needed.

3. `package-lock.json` (RSA cryptography dependency exposure)
   - `@peculiar/webcrypto@1.7.2` (`node_modules/@peculiar/webcrypto`)
   - `pkijs@3.4.3` (`node_modules/pkijs`)
   - Audit text (untrusted context): Dependencies rely on RSA key exchange or signatures. Triage determines whether the repository uses RSA directly and what upgrade or migration path applies.

## Confirmation

- Declared dependency (`package.json` line 153): `electron` `^45.3.4`.
- Resolved dependency (`package-lock.json`): `electron` `45.6.1`.
- Electron `45.6.1` release metadata (https://releases.electronjs.org/release/v45.6.1): Chromium `156.0.8078.129`, Node.js `24.23.0`, V8 `15.6.75.95-electron.3a67486a9f260d90`.

## Assessment

- Voyager does not implement its own TLS stack for normal page loads. Outbound browsing TLS is provided by Chromium/Electron.
- The repository itself does not contain configuration that enables or disables Chromium TLS key exchange groups. Therefore the effective post-quantum/hybrid key-exchange behavior is determined by the bundled Chromium/Electron runtime, not by Voyager source code.
- Public Chromium/Electron-facing references indicate X25519+ML-KEM hybrid key exchange is the default in current Chrome-family stacks (Chrome shipped X25519Kyber768/ML-KEM hybrid support by default starting in Chrome 124 desktop; later naming moved to X25519MLKEM768). Electron 45.6.1 bundles Chromium 156.0.8078.129, which is well after that rollout.
- A direct runtime/network capture was not performed in this environment (no app/browser launch). This confirms the bundled version from manifests/release metadata, but not a live negotiated TLS group on a specific network.
- `@peculiar/webcrypto` and `pkijs` are present as transitive dev dependencies of `app-builder-lib` (packaging toolchain), not direct Voyager dependencies and not imported by `src/`, `build/`, or `.github/` scripts. They are not in Voyager's runtime TLS/page-load path.
- These packages implement WebCrypto/PKI primitives and may support EC/RSA algorithms in general, but this repo does not use them directly. No repo-owned key generation/signing/verification/JWT/TLS code was found to migrate. Action is to monitor upstream `app-builder-lib`/package updates; no Voyager code/config change is appropriate now.
- RSA-specific note: no RSA key-exchange/signing implementation or configuration owned by Voyager was identified. Any RSA use by these transitive packages would be internal to packaging/build tooling (not browser runtime), so migration/upgrade path is via upstream dependency updates, not local crypto-code changes.

## Repo evidence (no owned crypto/TLS stack found)

- No owned JWT/signing/PKI implementation was identified in app source during this review.
- No IaC/TLS-termination config was identified in this repository.
- The previously noted `rejectUnauthorized: false` appears in `src/main/certificates/certificates.ts` for a certificate-viewer connection path (diagnostic/inspection behavior), not a PQC/key-exchange configuration.

## Recommendation

- No code or configuration change required for these findings.
- Keep Electron updated so Voyager inherits current Chromium TLS/security defaults.
- Keep packaging-toolchain dependencies updated (`app-builder-lib`/electron-builder chain) so transitive crypto/PKI packages are refreshed when upstream fixes/changes land.
- If stronger assurance is needed, perform a runtime TLS capture from a built Voyager app (for example, observe negotiated group is `X25519MLKEM768` on a TLS 1.3 endpoint) and record the result.

## External references

- Electron 45.6.1 release: https://releases.electronjs.org/release/v45.6.1
- Chrome 124 feature note (X25519Kyber768 enabled by default on desktop): https://chromestatus.com/feature/5257822742249472
- Cloudflare browser PQC support (X25519MLKEM768 default in modern Chrome-based browsers): https://developers.cloudflare.com/ssl/post-quantum-cryptography/pqc-support/
