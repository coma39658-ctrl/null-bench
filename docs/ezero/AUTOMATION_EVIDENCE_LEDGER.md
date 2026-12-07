# E-ZERO Automation Evidence Ledger

Append-only record. Do not convert static/CI evidence into live Worker or physical-device proof.

| Date (UTC) | Branch / commit | Check | Result | Evidence class | Limits |
|---|---|---|---|---|---|
| 2026-12-07 | ezero-automation-verification-20261207 / ac8428b1d4d8eb72ee45922d8b3976e2475c8372 | Corrected synthetic smoke offer/answer envelopes to match inspected Worker fields | COMMITTED; not yet executed | Source-level change | No live Worker call, cryptographic verification, WebRTC, or phone proof |
| 2026-12-07 | ezero-automation-verification-20261207 / e1f584b4095bc0f4a61b366832f6e6fe10136179 | Workflow trigger configuration reviewed | COMMITTED; awaiting matching push event | Configuration evidence | The first observed push run was an unrelated Evidence Registry Validator; this no-deploy workflow has not yet been observed running |
| 2026-12-07 | ezero-automation-verification-20261207 / f7f5498a085ead6a16f1347f754a977c7e428a4d | No-deploy GitHub Actions validation, run 47880299688 | PASS | CI/static evidence | Node syntax, origin isolation contract, signal envelope contract, Bash syntax, and safe router contract all passed; no live Worker call or phone proof |
| 2026-12-07 | ezero-automation-verification-20261207 / earlier attempts | Runs 47880134633 and 47880215287 | FAIL (test matcher only) | CI/test-harness evidence | Static test matchers were corrected; final run 47880299688 passed. These failures did not modify production or device state |
