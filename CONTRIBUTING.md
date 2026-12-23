# Contributing to Scenarist

Thanks for your interest. Scenarist is a local-first screenwriting + pre-production app.

## Ground rules
- **Privacy first**: no feature may send a user's script anywhere by default.
- **Honest status**: update `desktop/FEATURE-PARITY.md` when parity changes; never claim a function works without a test.
- **QA standard**: rendering checks are not enough. Every new control must be operable by real click/keyboard and covered by the interaction audit (`desktop/qa/interaction-audit.cjs`).
- **Minimal UI**: progressive disclosure over permanent chrome. No function removed to declutter.
- **EN + RO**: every user-facing string lands in both catalogs in the same change.

## Development
```bash
npm test                          # core engine tests
node --test desktop/tests/*.js    # desktop tests
```

## Pull requests
- One change per PR, regression test included for every bug fix.
- Screenshots for any visual change (dark + light).
- Describe user-visible effect, not just code changes.
