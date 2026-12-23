# SignPath Foundation application — prepared fields

Apply at https://signpath.org/apply.html (HubSpot form). Fields below are
ready to paste; personal fields (name, email) are filled by Fredy at submit.

## Eligibility check (official terms: https://signpath.org/terms.html)

| Condition | Scenarist | Status |
|---|---|---|
| No malware / PUP | Screenwriting desktop app | ✅ |
| OSI-approved license, no dual licensing | GPL-3.0-only, all components | ✅ |
| No proprietary code | Own code GPL; Electron/Chromium upstream OSS (MIT/BSD), unsigned DLLs allowed inside signed package | ✅ |
| Actively maintained | v2.4.2, multiple releases Dec 2026 | ✅ |
| Already released in signed form | Windows installer + portable on GitHub Releases | ✅ |
| Documented download page | README + landing with screenshots | ✅ |
| Own project / own binaries | Repo owned by maintainer; CI build from source (`.github/workflows/release-windows.yml`) | ✅ |
| No hacking tools | None | ✅ |
| Privacy / uninstall / system changes | `PRIVACY.md`; NSIS uninstaller; per-user install, no admin | ✅ |
| MFA for GitHub + SignPath | **Fredy must enable GitHub 2FA before applying** | ⚠️ action |
| Roles (authors/reviewers/approvers) | In `CODE-SIGNING-POLICY.md`; manual approval per release | ✅ |
| Code signing policy on homepage | `CODE-SIGNING-POLICY.md`, linked from README | ✅ |
| Metadata product name/version enforced | rcedit step in CI sets ProductName=Scenarist, version=release; enforce again in SignPath dashboard | ✅ prepared |
| Verifiable automated build | GitHub Actions workflow builds from source; SignPath GitHub connector verifies | ✅ prepared |
| **Verifiable reputation** (executable programs) | **New project: 0 stars/forks at application time. This is the main rejection risk.** Mitigation: honest application, real releases, documentation, growing usage; reapply later if rejected | ⚠️ risk |

## Form fields (paste-ready)

- **Project name:** Scenarist
- **Project handle / slug:** scenarist
- **Homepage:** https://fredyibbi.github.io/scenarist/
- **Repository:** https://github.com/FredyIBBI/scenarist
- **License:** GNU General Public License v3.0 only (GPL-3.0-only)
- **Download / releases:** https://github.com/FredyIBBI/scenarist/releases
- **Code signing policy:** https://github.com/FredyIBBI/scenarist/blob/main/CODE-SIGNING-POLICY.md
- **Privacy policy:** https://github.com/FredyIBBI/scenarist/blob/main/PRIVACY.md
- **What gets signed:** Windows NSIS installer (`Scenarist-Setup-x64.exe`)
  and portable `Scenarist.exe`, built by GitHub Actions from this repository.
- **Description:** Scenarist is a free, open-source (GPL-3.0), vibe-coded
  screenwriting and pre-production desktop application for directors — a free
  alternative to Final Draft. Write the script (Fountain/FDX/PDF), plan
  coverage and storyboard, produce shot lists/breakdowns/schedules, and
  analyze with a local script doctor. PC only (Windows/macOS/Linux),
  local-first, no accounts, no telemetry. Unsigned Windows builds trigger
  SmartScreen warnings for filmmakers downloading official GitHub releases;
  we request SignPath Foundation signing to verify release provenance and
  integrity. Builds run in GitHub Actions from the public repository, every
  release signing request will be manually approved by the maintainer, and
  the code signing policy and privacy policy are published in the repo.
- **Maintainer / approver:** FredyIBBI (GitHub repository owner)
- **Name / email:** *(Fredy fills at submit — not invented here)*

## After approval checklist

1. Install SignPath GitHub App on FredyIBBI/scenarist.
2. SignPath dashboard: project `scenarist`, trusted build system GitHub.com
   linked to the repo, signing policy `release-signing` (manual approval),
   artifact configurations from `.signpath/*.xml` with metadata restrictions
   (ProductName=Scenarist, ProductVersion=release version).
3. Create API token (submitter) → GitHub secret `SIGNPATH_API_TOKEN`;
   repo variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_ENABLED=true`.
4. Tag a release → workflow builds, submits, waits for manual approval,
   signed artifacts land in `dist/signed`.
5. Update README/landing: remove unsigned/SmartScreen notes, keep the
   "Free code signing provided by SignPath.io, certificate by SignPath
   Foundation" attribution.
